import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { hostClient, HostApiError } from '@/lib/host-client';
import { deploySite, DeployError } from '@/lib/deploy';
import { SUPPORTED_SCHEMA_VERSIONS, type SiteConfig } from '@/types/blocks';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> }
) {
  const { host_id, slug } = await params;
  // P1.11 enforcement (v0.0.24): 401 if unauthenticated; 403 if operator
  // without UserHostGrant or UserSiteGrant for this (host, slug). Admins/
  // superadmins bypass.
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  try {
    const config = await hostClient.getSiteConfig(host_id, slug);
    return NextResponse.json({ config });
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status === 404 ? 404 : 502 }
      );
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> }
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;
  const body = (await req.json().catch(() => null)) as SiteConfig | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'body must be a SiteConfig' }, { status: 400 });
  }
  if (body.slug !== slug) {
    return NextResponse.json(
      { error: `SiteConfig.slug (${body.slug}) must match url slug (${slug})` },
      { status: 400 }
    );
  }
  if (!(SUPPORTED_SCHEMA_VERSIONS as readonly number[]).includes(body.schema_version)) {
    return NextResponse.json(
      { error: `schema_version must be one of ${SUPPORTED_SCHEMA_VERSIONS.join(',')}` },
      { status: 400 }
    );
  }

  try {
    const res = await deploySite({
      hostId: host_id,
      actorUserId: userId,
      config: body,
    });
    return NextResponse.json({ ok: true, version: res.version });
  } catch (err) {
    if (err instanceof DeployError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

/**
 * Stage 3a — DELETE a site. Contract:
 *   1. Remote wipe via host-api DELETE /sites/:slug. Host-api removes
 *      /var/sites/<slug>/, /var/www/<slug>{,.new,.prev}/, and the per-slug
 *      nginx include if present. 404 from host-api is treated as success
 *      (idempotent — the site is already gone).
 *   2. Best-effort local cleanup: drop any Domain rows pointing at this slug
 *      on this host. We do this AFTER the host deletion, because a failed
 *      host deletion should leave the admin DB in the previous state so the
 *      operator can retry.
 *   3. Audit the deletion (action='site.deleted').
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> }
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;
  if (!/^[a-z0-9-]{2,50}$/.test(slug)) {
    return NextResponse.json({ error: 'invalid_slug' }, { status: 400 });
  }

  try {
    try {
      await hostClient.deleteSite(host_id, slug);
    } catch (err) {
      // 404 means the site is already gone — fine, keep going with DB cleanup.
      if (!(err instanceof HostApiError) || err.status !== 404) {
        throw err;
      }
    }

    const domains = await prisma.domain.deleteMany({
      where: { host_id, slug },
    });

    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'site.deleted',
      targetType: 'site',
      targetId: `${host_id}/${slug}`,
      meta: { domains_removed: domains.count },
    });

    return NextResponse.json({ ok: true, domains_removed: domains.count });
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { hostClient, HostApiError } from '@/lib/host-client';
import { deploySite, DeployError } from '@/lib/deploy';
import { LicenseRequiredError, requireLicenseForWrite } from '@/lib/license';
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

  // v0.0.99 — license gate (#1). Saving block edits is a paid write path.
  // Match the response shape used by api/admin/users/route.ts:88-99 so the
  // dashboard banner + UI fetch wrapper handle 402 uniformly.
  try {
    await requireLicenseForWrite();
  } catch (err) {
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    throw err;
  }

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
    // v0.0.99 — deploy.ts backstop. Should be unreachable because the
    // route-level gate above runs first, but kept so a future refactor
    // can't silently regress to 500.
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

/**
 * Stage 3a — DELETE a site. Contract:
 *   1. Drop Domain rows for this (host, slug) — always.
 *   2. v0.0.74: when body.purge === true, also call host-api DELETE
 *      /sites/:slug to wipe /var/sites/<slug>/, /var/www/<slug>{,.new,.prev}/,
 *      and the nginx include + reload. 404 = already gone, treated as ok.
 *   3. Audit:
 *      - action='site.deleted' (always) with domains_removed
 *      - action='site.purged_from_host' (when purge=true) with bytes_freed
 *
 * Default purge=false. The "Also purge from host VM" checkbox in
 * DeleteSiteButton flips it to true. The default-off behavior protects
 * against accidental data loss; an operator who removes a site from admin
 * by mistake can re-attach the host record to recover the on-disk content.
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

  // v0.0.74 — read optional {purge:boolean} body. Default false. Tolerate
  // empty bodies (older clients sent no body at all).
  let purge = false;
  try {
    const raw = await req.text();
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.purge === true) {
        purge = true;
      }
    }
  } catch {/* ignore — default to no-purge on malformed body */}

  try {
    let purgeReport: {
      bytes_freed: number;
      nginx_reloaded: boolean;
      removed?: Record<string, boolean>;
      already_gone: boolean;
    } | null = null;

    if (purge) {
      try {
        const r = await hostClient.deleteSite(host_id, slug);
        purgeReport = {
          bytes_freed: r.bytes_freed ?? 0,
          nginx_reloaded: r.nginx_reloaded ?? false,
          removed: r.removed,
          already_gone: false,
        };
      } catch (err) {
        if (err instanceof HostApiError && err.status === 404) {
          // Site already gone — fine; record zero bytes freed.
          purgeReport = { bytes_freed: 0, nginx_reloaded: false, already_gone: true };
        } else {
          throw err;
        }
      }
    }

    const domains = await prisma.domain.deleteMany({
      where: { host_id, slug },
    });

    const ip = clientIp(req);
    await audit({
      actorUserId: userId,
      ip,
      action: 'site.deleted',
      targetType: 'site',
      targetId: `${host_id}/${slug}`,
      meta: { domains_removed: domains.count, purged: purge },
    });
    if (purgeReport) {
      await audit({
        actorUserId: userId,
        ip,
        action: 'site.purged_from_host',
        targetType: 'site',
        targetId: `${host_id}/${slug}`,
        meta: {
          bytes_freed: purgeReport.bytes_freed,
          nginx_reloaded: purgeReport.nginx_reloaded,
          removed: purgeReport.removed ?? null,
          already_gone: purgeReport.already_gone,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      domains_removed: domains.count,
      purged: purge,
      bytes_freed: purgeReport?.bytes_freed ?? 0,
      nginx_reloaded: purgeReport?.nginx_reloaded ?? false,
    });
  } catch (err) {
    if (err instanceof HostApiError) {
      return NextResponse.json({ error: err.message }, { status: 502 });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

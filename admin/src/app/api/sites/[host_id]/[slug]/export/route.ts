import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { audit } from '@/lib/audit';
import { hostClient, HostApiError } from '@/lib/host-client';
import { LicenseRequiredError } from '@/lib/license';
import { currentLicenseContext, encodeOrxsite } from '@/lib/site-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteCtx { params: Promise<{ host_id: string; slug: string }> }

/**
 * v0.0.15 — GET /api/sites/:host_id/:slug/export
 *
 * Returns a `.orxsite` binary (see admin/src/lib/site-export.ts for the
 * format). Config-only today: the SiteConfig JSON plus license context
 * (license_id + customer_id) signed with an HMAC derived from the
 * licensor's embedded pubkey.
 *
 * Doesn't include assets/documents in v1 — operators re-upload those
 * after import. A v2 of the format will roll in asset payloads.
 */
export async function GET(req: NextRequest, ctx: RouteCtx) {
  const { host_id, slug } = await ctx.params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const uid = guard.userId;

  const host = await prisma.hostVM.findUnique({ where: { id: host_id } });
  if (!host) return NextResponse.json({ error: 'host_not_found' }, { status: 404 });

  // v0.0.99 — license gate (#4 backstop). currentLicenseContext now throws
  // on missing/invalid/expired (via requireLicenseForWrite); the null branch
  // is only reached when the JWT is valid but its sub claim is malformed.
  let lic: Awaited<ReturnType<typeof currentLicenseContext>>;
  try {
    lic = await currentLicenseContext();
  } catch (err) {
    if (err instanceof LicenseRequiredError) {
      return NextResponse.json(
        { error: err.code, detail: err.message },
        { status: 402 },
      );
    }
    throw err;
  }
  if (!lic) {
    return NextResponse.json(
      { error: 'license_jwt_malformed', detail: 'License token has no customer claim.' },
      { status: 500 },
    );
  }

  let config;
  try {
    config = await hostClient.getSiteConfig(host.id, slug);
  } catch (err) {
    if (err instanceof HostApiError && err.status === 404) {
      return NextResponse.json({ error: 'site_not_found' }, { status: 404 });
    }
    return NextResponse.json(
      { error: 'host_error', detail: (err as Error).message },
      { status: 502 },
    );
  }

  const buf = encodeOrxsite({
    license_id: lic.license_id,
    customer_id: lic.customer_id,
    host_label: host.label,
    slug,
    config,
  });

  await audit({
    actorUserId: uid,
    ip: clientIp(req) ?? null,
    action: 'site.export',
    targetType: 'site',
    targetId: `${host.id}/${slug}`,
    meta: { license_id: lic.license_id, customer_id: lic.customer_id, bytes: buf.byteLength },
  });

  const filename = `${host.label}-${slug}-${new Date().toISOString().slice(0, 10)}.orxsite`;
  // NextResponse body can be a Buffer — Next serialises via the Web
  // Streams adapter and sets Content-Length automatically.
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

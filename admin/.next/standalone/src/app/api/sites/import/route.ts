import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { deploySite, DeployError } from '@/lib/deploy';
import { hostClient, HostApiError } from '@/lib/host-client';
import { requireHostAccess } from '@/lib/grant-guard';
import { LicenseRequiredError } from '@/lib/license';
import {
  currentLicenseContext,
  decodeOrxsite,
  type ExportPayload,
} from '@/lib/site-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Cap orxsite upload size to 8 MiB — config-only format, real-world
// payloads are <200 KiB. Anything bigger is malice or a bug.
const MAX_IMPORT_BYTES = 8 * 1024 * 1024;

const QuerySchema = z.object({
  host_id: z.string().uuid(),
  /** Optional target slug — overrides what's in the file. Useful for
   *  importing the same export into `staging` + `prod` on the same host. */
  slug: z.string().regex(/^[a-z0-9-]{2,50}$/).optional(),
  /** Skip the overwrite guard — allow importing onto an existing slug.
   *  Default false (refuse, same as POST /api/sites). */
  overwrite: z.enum(['0', '1']).optional(),
});

/**
 * v0.0.15 — POST /api/sites/import
 *
 * Body: raw `.orxsite` bytes (application/octet-stream).
 * Query:
 *   host_id (required) — target host row
 *   slug (optional) — override the slug from the file
 *   overwrite=1 — allow overwriting an existing site on the target
 *
 * Flow:
 *   1. Read + decode the file (HMAC verify, gzip+JSON parse).
 *   2. Verify payload.customer_id matches this admin's license customer_id.
 *   3. Verify target host is active.
 *   4. Look up existing site; 409 unless overwrite=1.
 *   5. deploySite with the imported config (config.slug overridden to the
 *      query slug if supplied).
 *   6. Audit event `site.import`.
 */
export async function POST(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const query = QuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!query.success) {
    return NextResponse.json(
      { error: 'invalid_query', issues: query.error.issues },
      { status: 400 },
    );
  }
  const { host_id, slug: slugOverride, overwrite } = query.data;

  // P1.11 — IDOR guard. Operators can only import into hosts they've been
  // granted access to. Superadmin/admin bypass is handled inside the helper.
  const guard = await requireHostAccess(host_id);
  if (!guard.ok) return guard.deny;

  const host = await prisma.hostVM.findUnique({ where: { id: host_id } });
  if (!host) return NextResponse.json({ error: 'host_not_found' }, { status: 404 });
  // v0.0.98 — see api/sites/route.ts: gate on bootstrap_state, not status.
  if (host.bootstrap_state !== 'ok') {
    return NextResponse.json(
      { error: `host bootstrap_state=${host.bootstrap_state}, cannot import` },
      { status: 409 },
    );
  }

  // v0.0.99 — license gate (#6). currentLicenseContext now throws on
  // missing/invalid/expired (via requireLicenseForWrite); the null branch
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

  const bodyBuf = Buffer.from(await req.arrayBuffer());
  if (bodyBuf.byteLength === 0) {
    return NextResponse.json({ error: 'empty_body' }, { status: 400 });
  }
  if (bodyBuf.byteLength > MAX_IMPORT_BYTES) {
    return NextResponse.json(
      { error: 'too_large', detail: `max ${MAX_IMPORT_BYTES} bytes` },
      { status: 413 },
    );
  }

  const decoded = decodeOrxsite(bodyBuf);
  if (!decoded.ok) {
    return NextResponse.json(
      {
        error: `decode_${decoded.reason}`,
        detail: decoded.detail ?? humanReason(decoded.reason),
      },
      { status: 400 },
    );
  }
  const payload: ExportPayload = decoded.payload;

  if (payload.customer_id !== lic.customer_id) {
    return NextResponse.json(
      {
        error: 'customer_mismatch',
        detail: `this .orxsite was exported for customer "${payload.customer_id}"; current admin is licensed to "${lic.customer_id}". Refusing to import.`,
      },
      { status: 403 },
    );
  }

  const targetSlug = slugOverride ?? payload.slug;

  // Overwrite guard — same shape as POST /api/sites.
  if (overwrite !== '1') {
    try {
      const existing = await hostClient.getSiteConfig(host.id, targetSlug);
      if (existing) {
        return NextResponse.json(
          {
            error: 'site_exists',
            detail: `site "${targetSlug}" already exists on this host (version ${existing.version}). Pass overwrite=1 in the query to replace it, or pick a different slug.`,
          },
          { status: 409 },
        );
      }
    } catch (err) {
      if (!(err instanceof HostApiError && err.status === 404)) {
        return NextResponse.json(
          { error: 'host_check_failed', detail: (err as Error).message },
          { status: 502 },
        );
      }
    }
  }

  // Force the slug into the config we write so host-api's slug-equality
  // check (PUT /sites/:slug validator) passes even if the caller chose a
  // different target slug than what was in the file.
  const configToDeploy = { ...payload.config, slug: targetSlug };

  try {
    const res = await deploySite({
      hostId: host.id,
      actorUserId: uid,
      config: configToDeploy,
    });
    await audit({
      actorUserId: uid,
      ip: clientIp(req) ?? null,
      action: 'site.import',
      targetType: 'site',
      targetId: `${host.id}/${targetSlug}`,
      meta: {
        source_license_id: payload.license_id,
        source_exported_at: payload.exported_at,
        source_host_label: payload.host_label,
        source_slug: payload.slug,
        target_slug: targetSlug,
        overwrite: overwrite === '1',
      },
    });
    return NextResponse.json({
      ok: true,
      host_id: host.id,
      slug: targetSlug,
      version: res.version,
      imported_from: {
        host_label: payload.host_label,
        slug: payload.slug,
        license_id: payload.license_id,
        exported_at: payload.exported_at,
      },
    });
  } catch (err) {
    if (err instanceof DeployError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 },
    );
  }
}

function humanReason(reason: string): string {
  switch (reason) {
    case 'bad_magic':
      return 'Not an Orox site export file.';
    case 'unknown_version':
      return 'Export format version is newer than this admin understands. Upgrade admin.';
    case 'too_short':
      return 'Export file is truncated.';
    case 'length_mismatch':
      return 'Export file length header does not match body.';
    case 'hmac_mismatch':
      return 'Signature did not verify — file was produced by a different product or has been modified.';
    case 'bad_gzip':
      return 'Export body is not valid gzip — possible corruption.';
    case 'bad_json':
      return 'Export body is not valid JSON.';
    case 'missing_fields':
      return 'Export is missing required fields (license_id / customer_id / config).';
    default:
      return reason;
  }
}

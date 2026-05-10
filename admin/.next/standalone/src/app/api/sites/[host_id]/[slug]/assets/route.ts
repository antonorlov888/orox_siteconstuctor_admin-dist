import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { hostClient } from '@/lib/host-client';
import { LicenseRequiredError, requireLicenseForWrite } from '@/lib/license';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 25 * 1024 * 1024;
// C-2 (2026-04-23): SVG excluded — see vms/host-api/src/routes/assets.ts for
// the rationale. Keep both allowlists in sync.
const ALLOWED = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
// v0.0.127 — favicons get a slightly wider set (adds ICO). Stay in sync
// with vms/host-api/src/routes/assets.ts ALLOWED_FAVICON_IMAGE.
const ALLOWED_FAVICON = new Set([
  ...ALLOWED,
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

// Host-api restricts :name path param to [a-zA-Z0-9_-]{1,64}. Derive a safe
// logical name from the uploaded filename (strip extension, keep only allowed
// chars). If nothing usable remains, fall back to a random id.
const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
function toAssetName(raw: string): string {
  const base = raw.replace(/\.[^.]*$/, '');
  const cleaned = base.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  if (ID_RE.test(cleaned)) return cleaned;
  return `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> }
) {
  const { host_id, slug } = await params;
  // P1.11 enforcement: 401/403 via grant guard.
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;

  // v0.0.99 — license gate (#2). Asset uploads are paid writes.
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

  const fd = await req.formData().catch(() => null);
  const file = fd?.get('file');
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'field "file" required' }, { status: 400 });
  }
  // v0.0.127 — derive name FIRST so we can pick the right allowlist
  // (favicons may be ICO; everything else is png/jpg/webp/gif only).
  const explicitNameForCheck = fd?.get('name');
  const isFaviconUpload =
    typeof explicitNameForCheck === 'string' && explicitNameForCheck === 'favicon';
  const allowedSet = isFaviconUpload ? ALLOWED_FAVICON : ALLOWED;
  if (!allowedSet.has(file.type)) {
    return NextResponse.json(
      { error: `Content-Type "${file.type}" not allowed` },
      { status: 400 }
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `file exceeds ${MAX_BYTES} bytes` },
      { status: 413 }
    );
  }
  const buf = Buffer.from(await file.arrayBuffer());
  // Allow caller to pass an explicit asset id via form field "name"; otherwise
  // derive from the uploaded filename.
  const explicitName = fd?.get('name');
  const name =
    typeof explicitName === 'string' && ID_RE.test(explicitName)
      ? explicitName
      : toAssetName(file.name || 'asset');
  try {
    const res = await hostClient.uploadAsset(host_id, slug, {
      name,
      type: file.type,
      buffer: buf,
    });
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'site.upload_asset',
      targetType: 'site',
      targetId: `${host_id}/${slug}`,
      meta: { name, size: file.size, path: res.path },
    });
    // Expose the host-side path as file_ref to preserve the browser-facing
    // JSON shape callers already depend on.
    return NextResponse.json({ file_ref: res.path, name, size: res.size });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 });
  }
}

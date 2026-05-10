import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/session';
import { requireSiteAccess } from '@/lib/grant-guard';
import { hostClient } from '@/lib/host-client';
import { LicenseRequiredError, requireLicenseForWrite } from '@/lib/license';
import { audit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/**
 * PDF-only upload endpoint for the Documents block.
 *
 * Defense-in-depth (server side):
 *   1. Reject anything whose multipart Content-Type isn't application/pdf.
 *   2. Read the first 5 bytes; require "%PDF-".
 *   3. Forward to host-api as application/pdf (host-api re-validates).
 */
const MAX_BYTES = 50 * 1024 * 1024; // 50 MB — matches nginx client_max_body_size

export async function POST(
  req: Request,
  { params }: { params: Promise<{ host_id: string; slug: string }> }
) {
  const { host_id, slug } = await params;
  const guard = await requireSiteAccess(host_id, slug);
  if (!guard.ok) return guard.deny;
  const userId = guard.userId;

  // v0.0.99 — license gate (#2 — PDF upload variant).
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

  if (file.type && file.type !== 'application/pdf') {
    return NextResponse.json(
      { error: `Content-Type "${file.type}" is not application/pdf` },
      { status: 400 }
    );
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `file exceeds ${MAX_BYTES} bytes` },
      { status: 413 }
    );
  }

  const arrayBuf = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  if (bytes.length < 5) {
    return NextResponse.json({ error: 'file is empty / too short' }, { status: 400 });
  }
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]);
  if (magic !== '%PDF-') {
    return NextResponse.json(
      { error: 'file does not begin with "%PDF-" — refused' },
      { status: 400 }
    );
  }

  // Host-api restricts :id to [a-zA-Z0-9_-]{1,64}. Derive from filename or
  // generate. Allow the client to pass an explicit id via form field "id".
  const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
  const explicitId = fd?.get('id');
  const derivedFromName = (file.name || '')
    .replace(/\.[^.]*$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 64);
  const id =
    typeof explicitId === 'string' && ID_RE.test(explicitId)
      ? explicitId
      : ID_RE.test(derivedFromName)
      ? derivedFromName
      : `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  try {
    const res = await hostClient.uploadDocument(host_id, slug, {
      id,
      buffer: Buffer.from(bytes),
    });
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'site.upload_document',
      targetType: 'site',
      targetId: `${host_id}/${slug}`,
      meta: { id, name: file.name, size: file.size, path: res.path },
    });
    return NextResponse.json({ file_ref: res.path, id, size: res.size });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 502 }
    );
  }
}

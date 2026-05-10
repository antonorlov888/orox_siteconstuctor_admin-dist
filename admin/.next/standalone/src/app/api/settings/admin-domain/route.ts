import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireUserId, clientIp } from '@/lib/session';
import { ForbiddenError, requireSuperadmin } from '@/lib/roles';
import { audit } from '@/lib/audit';
import { attachAdminDomain, currentAdminDomain, isValidFqdn } from '@/lib/admin-domain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Schema = z.object({
  fqdn: z.string().trim().toLowerCase(),
});

export async function GET() {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can read admin-domain status.' },
        { status: 403 }
      );
    }
    throw err;
  }
  const { url, fqdn } = currentAdminDomain();
  return NextResponse.json({
    nextauth_url: url,
    fqdn,
    admin_email: (process.env.ADMIN_EMAIL ?? '').trim() || null,
  });
}

export async function POST(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    await requireSuperadmin(uid);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json(
        { error: 'forbidden', detail: 'Only superadmins can attach a domain to the admin VM.' },
        { status: 403 }
      );
    }
    throw err;
  }

  const body = await req.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const fqdn = parsed.data.fqdn;
  if (!isValidFqdn(fqdn)) {
    return NextResponse.json(
      { error: 'invalid_fqdn', detail: `"${fqdn}" is not a valid FQDN.` },
      { status: 400 }
    );
  }

  const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim();
  if (!adminEmail || adminEmail === 'admin@example.com') {
    return NextResponse.json(
      {
        error: 'admin_email_missing',
        detail:
          'ADMIN_EMAIL is empty or default in /opt/ff-admin/admin/.env — Let’s Encrypt requires a real registration email. Edit the file and restart ff-admin, then retry.',
      },
      { status: 412 }
    );
  }

  const ip = clientIp(req) ?? null;
  const result = await attachAdminDomain(fqdn);

  await audit({
    actorUserId: uid,
    ip,
    action: 'admin_domain.attach',
    targetType: 'AdminDomain',
    targetId: fqdn,
    meta: { ok: result.ok, code: result.code, stderr: result.stderr.slice(-500) },
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: 'attach_failed',
        code: result.code,
        stdout: result.stdout.slice(-2000),
        stderr: result.stderr.slice(-2000),
      },
      { status: 502 }
    );
  }

  // The current ff-admin process restarts as part of the wrapper's last step.
  // The response below races the restart; the client must reconnect to the
  // new URL. The UI page handles that hand-off.
  return NextResponse.json({
    ok: true,
    fqdn,
    new_url: `https://${fqdn}`,
    stdout: result.stdout.slice(-2000),
  });
}

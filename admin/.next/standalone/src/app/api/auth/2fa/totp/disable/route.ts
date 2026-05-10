import { NextResponse, type NextRequest } from 'next/server';
import { requireUserId, clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { prisma } from '@/lib/db';
import bcrypt from 'bcryptjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * P1.10 — POST /api/auth/2fa/totp/disable
 *
 * Disable TOTP 2FA for the authenticated user. Requires re-confirmation
 * of the user's password to protect against an attacker with a hijacked
 * session disabling 2FA on a compromised account.
 *
 * Body: { current_password: string }
 *
 * Effect: sets enabled=false, clears recovery_codes_hash. The user can
 * re-enroll any time via /api/auth/2fa/totp/enroll begin.
 */
export async function POST(req: NextRequest) {
  const uid = await requireUserId().catch(() => null);
  if (!uid) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const ip = clientIp(req) ?? null;

  let body: { current_password?: string } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  if (!body.current_password) {
    return NextResponse.json({ error: 'current_password_required' }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: uid },
    select: { email: true, password_hash: true },
  });
  if (!user) return NextResponse.json({ error: 'user_not_found' }, { status: 401 });

  const ok = await bcrypt.compare(body.current_password, user.password_hash);
  if (!ok) {
    await audit({
      actorUserId: uid,
      ip,
      action: 'twofa.totp_disable_bad_password',
      meta: { email: user.email },
    });
    return NextResponse.json({ error: 'wrong_password' }, { status: 401 });
  }

  await prisma.twoFactorSetting.updateMany({
    where: { user_id: uid, mode: 'totp' },
    data: { enabled: false, recovery_codes_hash: null },
  });
  await audit({
    actorUserId: uid,
    ip,
    action: 'twofa.totp_disabled',
    meta: { email: user.email },
  });
  return NextResponse.json({ ok: true });
}

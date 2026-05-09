import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { recordIpAttempt } from '@/lib/rate-limit';
import {
  INTERMEDIATE_COOKIE_PW_OK,
  INTERMEDIATE_COOKIE_2FA_OK,
  INTERMEDIATE_TTL_SEC,
  signIntermediateToken,
  verifyIntermediateToken,
} from '@/lib/twofa';
import { verifyTotpCode, verifyRecoveryCode } from '@/lib/twofa-totp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * P1.10 — POST /api/auth/2fa/totp/verify
 *
 * Login-time TOTP verification. Mirrors /api/auth/2fa/verify (email-OTP)
 * but does TOTP authenticator-app verification + falls back to recovery
 * codes if the user lost their device.
 *
 * Flow precondition: user has just passed POST /api/auth/auth/password-step
 * which set ff_pw_ok cookie. authorize() in lib/auth.ts will refuse the
 * eventual NextAuth signIn unless ff_2fa_ok is also present, which only
 * THIS endpoint can mint.
 *
 * Body: { code: string, kind?: 'totp' | 'recovery' }
 *   - 'totp' (default): 6-digit code from authenticator app
 *   - 'recovery':       XXXXX-XXXXX one-shot code
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rate = await recordIpAttempt(ip);
  if (!rate.allowed) {
    await audit({ ip, action: 'twofa.totp_rate_limited', meta: {} });
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  let body: { code?: string; kind?: 'totp' | 'recovery' } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  if (!body.code || typeof body.code !== 'string') {
    return NextResponse.json({ error: 'code_required' }, { status: 400 });
  }

  // Resolve UID from the ff_pw_ok intermediate cookie. This is set by
  // /api/auth/password-step on a successful password verify.
  const cookieHeader = req.headers.get('cookie') || '';
  const pwCookie = extractCookie(cookieHeader, INTERMEDIATE_COOKIE_PW_OK);
  const pwPayload = verifyIntermediateToken(pwCookie);
  if (!pwPayload || pwPayload.phase !== 'pw_ok') {
    await audit({ ip, action: 'twofa.totp_no_pw_ok', meta: {} });
    return NextResponse.json({ error: 'pw_step_required' }, { status: 401 });
  }

  const userId = pwPayload.uid;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return NextResponse.json({ error: 'user_not_found' }, { status: 401 });

  const kind = body.kind === 'recovery' ? 'recovery' : 'totp';
  let ok = false;
  let recoveryRemaining: number | undefined;
  if (kind === 'totp') {
    ok = await verifyTotpCode(userId, body.code);
  } else {
    const r = await verifyRecoveryCode(userId, body.code);
    ok = r.ok;
    recoveryRemaining = r.remaining;
  }

  if (!ok) {
    await audit({
      actorUserId: userId,
      ip,
      action: kind === 'totp' ? 'twofa.totp_failed' : 'twofa.recovery_failed',
      meta: { email: user.email },
    });
    return NextResponse.json({ error: 'invalid_code' }, { status: 401 });
  }

  // Mint ff_2fa_ok cookie. authorize() will accept the eventual signIn.
  const token = signIntermediateToken(userId, '2fa_ok', INTERMEDIATE_TTL_SEC);
  const res = NextResponse.json({
    ok: true,
    method: kind,
    ...(recoveryRemaining !== undefined ? { recovery_remaining: recoveryRemaining } : {}),
  });
  res.cookies.set({
    name: INTERMEDIATE_COOKIE_2FA_OK,
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: INTERMEDIATE_TTL_SEC,
  });
  await audit({
    actorUserId: userId,
    ip,
    action: kind === 'totp' ? 'twofa.totp_ok' : 'twofa.recovery_ok',
    meta: { email: user.email, recovery_remaining: recoveryRemaining ?? null },
  });
  return res;
}

function extractCookie(header: string, name: string): string | null {
  const parts = header.split(';');
  for (const p of parts) {
    const [k, ...rest] = p.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return null;
}

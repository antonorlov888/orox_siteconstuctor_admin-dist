import { NextResponse, type NextRequest } from 'next/server';
import { clientIp } from '@/lib/session';
import { audit } from '@/lib/audit';
import { recordIpAttempt } from '@/lib/rate-limit';
import {
  verifyChallenge,
  verifyIntermediateToken,
  signIntermediateToken,
  INTERMEDIATE_COOKIE_PW_OK,
  INTERMEDIATE_COOKIE_2FA_OK,
  INTERMEDIATE_TTL_SEC,
} from '@/lib/twofa';

/**
 * Stage 2 (v0.2.3) — POST /api/auth/2fa/verify.
 *
 * Input: { code: "123456" }. Requires the ff_pw_ok cookie minted by
 * /api/auth/password-step. On success, issues a signed ff_2fa_ok cookie (5
 * min TTL) that lib/auth.ts authorize() will consume when the UI follows
 * up with NextAuth's signIn.
 */
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rate = await recordIpAttempt(ip);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  const cookie = req.cookies.get(INTERMEDIATE_COOKIE_PW_OK)?.value ?? null;
  const payload = verifyIntermediateToken(cookie);
  if (!payload || payload.phase !== 'pw_ok') {
    return NextResponse.json({ error: 'no_pending_login' }, { status: 401 });
  }

  let body: { code?: string } = {};
  try {
    body = (await req.json()) as { code?: string };
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  const code = body.code?.trim() ?? '';
  if (!/^[0-9]{6}$/.test(code)) {
    return NextResponse.json({ error: 'bad_code' }, { status: 400 });
  }

  const result = await verifyChallenge(payload.uid, code);
  if (!result.ok) {
    await audit({
      actorUserId: payload.uid,
      ip,
      action: '2fa.verify_failed',
      meta: { reason: result.reason },
    });
    return NextResponse.json({ error: result.reason }, { status: 401 });
  }

  await audit({ actorUserId: payload.uid, ip, action: '2fa.verify_ok' });
  const token = signIntermediateToken(payload.uid, '2fa_ok', INTERMEDIATE_TTL_SEC);
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: INTERMEDIATE_COOKIE_2FA_OK,
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: INTERMEDIATE_TTL_SEC,
  });
  return res;
}

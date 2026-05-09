/**
 * v0.0.36 — POST a fresh 2FA code to mint a step-up cookie.
 * Auditor's #7. The cookie is required to call destructive routes when
 * FF_REQUIRE_STEP_UP=1.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { requireUserId, clientIp } from '@/lib/session';
import { verifyTotpCode, verifyRecoveryCode } from '@/lib/twofa-totp';
import { signStepUp, STEP_UP_COOKIE, stepUpTtlSec } from '@/lib/step-up';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';

export async function POST(req: NextRequest): Promise<Response> {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: { code?: string; scope?: 'destructive' | 'admin' } = {};
  try {
    body = (await req.json()) as { code?: string; scope?: 'destructive' | 'admin' };
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  const code = (body.code ?? '').trim();
  const scope = body.scope === 'admin' ? 'admin' : 'destructive';
  if (!code) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  // Try TOTP first, then a recovery code.
  let ok = false;
  let via: 'totp' | 'recovery' = 'totp';
  if (/^\d{6,8}$/.test(code)) {
    ok = await verifyTotpCode(userId, code);
  }
  if (!ok) {
    const r = await verifyRecoveryCode(userId, code);
    ok = r.ok;
    if (ok) via = 'recovery';
  }
  if (!ok) {
    await audit({
      actorUserId: userId,
      ip: clientIp(req),
      action: 'twofa.totp_failed',
      meta: { context: 'step_up' },
    });
    return NextResponse.json({ error: 'bad_code' }, { status: 401 });
  }

  await audit({
    actorUserId: userId,
    ip: clientIp(req),
    action: 'twofa.totp_ok',
    meta: { context: 'step_up', scope, via },
  });

  const token = signStepUp(userId, scope);
  const res = NextResponse.json({ ok: true, scope, expires_in: stepUpTtlSec() });
  res.cookies.set({
    name: STEP_UP_COOKIE,
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: stepUpTtlSec(),
  });
  return res;
}

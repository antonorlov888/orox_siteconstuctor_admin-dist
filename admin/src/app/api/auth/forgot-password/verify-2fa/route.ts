import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';
import {
  signIntermediateToken,
  verifyIntermediateToken,
  verifyChallenge,
  INTERMEDIATE_COOKIE_PWRESET_PENDING,
  INTERMEDIATE_COOKIE_PWRESET_OK,
  INTERMEDIATE_TTL_SEC,
} from '@/lib/twofa';
import { verifyTotpCode } from '@/lib/twofa-totp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * v0.0.49 — POST /api/auth/forgot-password/verify-2fa
 *
 * Body: { code }
 * Cookies in: ff_pwreset_pending (set by /start)
 * Cookies out (on success): ff_pwreset_ok
 *
 * Reads the user's 2FA mode and verifies the code via the same primitive
 * the login flow uses (verifyTotpCode for TOTP, verifyChallenge for email).
 * On success, swaps the pending cookie for the OK cookie. The set-password
 * endpoint is the only thing that consumes ff_pwreset_ok.
 */

const Schema = z.object({
  code: z.string().regex(/^[0-9]{6,8}$/, 'enter the 6-digit code'),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_code' }, { status: 400 });
  }
  const ip = clientIp(req) ?? null;

  const pending = req.cookies.get(INTERMEDIATE_COOKIE_PWRESET_PENDING)?.value;
  const payload = verifyIntermediateToken(pending);
  if (!payload || payload.phase !== 'pwreset_pending') {
    return NextResponse.json(
      { error: 'pending_cookie_missing', detail: 'Start the forgot-password flow again.' },
      { status: 401 },
    );
  }

  const user = await prisma.user.findUnique({ where: { id: payload.uid } });
  if (!user) {
    return NextResponse.json({ error: 'user_not_found' }, { status: 404 });
  }
  const setting = await prisma.twoFactorSetting.findUnique({
    where: { user_id: user.id },
    select: { mode: true, enabled: true },
  });
  if (!setting?.enabled) {
    return NextResponse.json({ error: '2fa_not_enabled' }, { status: 409 });
  }
  const mode = setting.mode === 'totp' ? 'totp' : 'email';

  let ok = false;
  if (mode === 'totp') {
    ok = await verifyTotpCode(user.id, parsed.data.code);
  } else {
    const r = await verifyChallenge(user.id, parsed.data.code);
    ok = r.ok;
  }

  if (!ok) {
    await audit({
      actorUserId: user.id,
      ip,
      action: 'pwreset.verify_2fa_failed',
      meta: { mode },
    });
    return NextResponse.json({ error: 'bad_code' }, { status: 401 });
  }

  await audit({
    actorUserId: user.id,
    ip,
    action: 'pwreset.verify_2fa_ok',
    meta: { mode },
  });

  const okToken = signIntermediateToken(user.id, 'pwreset_ok', INTERMEDIATE_TTL_SEC);
  const res = NextResponse.json({ ok: true });
  // Drop the pending cookie + set the OK cookie so the next POST can land.
  res.cookies.set({
    name: INTERMEDIATE_COOKIE_PWRESET_PENDING,
    value: '',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  res.cookies.set({
    name: INTERMEDIATE_COOKIE_PWRESET_OK,
    value: okToken,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: INTERMEDIATE_TTL_SEC,
  });
  return res;
}

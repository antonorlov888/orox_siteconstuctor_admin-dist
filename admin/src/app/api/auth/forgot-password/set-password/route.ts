import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';
import {
  verifyIntermediateToken,
  INTERMEDIATE_COOKIE_PWRESET_OK,
} from '@/lib/twofa';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BCRYPT_COST = 12;
const MIN_PASSWORD_LEN = 12;

const Schema = z.object({
  password: z.string().min(MIN_PASSWORD_LEN, `password must be ≥ ${MIN_PASSWORD_LEN} characters`),
});

/**
 * v0.0.49 — POST /api/auth/forgot-password/set-password
 *
 * Body: { password }
 * Cookies in: ff_pwreset_ok (set by /verify-2fa)
 *
 * Single-use: the cookie is cleared on success and on every failure path
 * that consumed the user_id. Caller must restart the flow if they fail
 * to set a valid password before TTL expires.
 *
 * Side effect: clears failed_attempts + locked_until so a user who reset
 * because they were locked out can log in immediately.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const ip = clientIp(req) ?? null;

  const okCookie = req.cookies.get(INTERMEDIATE_COOKIE_PWRESET_OK)?.value;
  const payload = verifyIntermediateToken(okCookie);
  if (!payload || payload.phase !== 'pwreset_ok') {
    await audit({
      ip,
      action: 'pwreset.set_password_no_token',
    });
    return NextResponse.json(
      {
        error: 'reset_token_missing',
        detail: 'Verify your 2FA code first, or restart the forgot-password flow.',
      },
      { status: 401 },
    );
  }

  const user = await prisma.user.findUnique({ where: { id: payload.uid } });
  if (!user) {
    return NextResponse.json({ error: 'user_not_found' }, { status: 404 });
  }

  const hash = await bcrypt.hash(parsed.data.password, BCRYPT_COST);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      password_hash: hash,
      failed_attempts: 0,
      locked_until: null,
    },
  });

  await audit({
    actorUserId: user.id,
    ip,
    action: 'pwreset.set_password_ok',
    meta: { email: user.email },
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: INTERMEDIATE_COOKIE_PWRESET_OK,
    value: '',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}

/**
 * v0.0.35 — OIDC Authorization Code Grant callback. Auditor's #2.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { processCallback, findOrCreateUserFromOidc } from '@/lib/oidc';
import { signSsoFinishToken } from '@/lib/sso-finish-token';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';

export const runtime = 'nodejs';

export async function GET(req: NextRequest): Promise<Response> {
  const ip = clientIp(req);
  const stateCookie = req.cookies.get('ff_oidc_state')?.value ?? '';
  const [storedState, codeVerifier, dest] = stateCookie.split(':');
  if (!storedState || !codeVerifier) {
    await audit({ ip, action: 'login_failed', meta: { reason: 'oidc_state_cookie_missing' } });
    return NextResponse.json({ error: 'state_missing' }, { status: 400 });
  }

  let claims;
  try {
    claims = await processCallback(req.nextUrl.toString(), codeVerifier, storedState);
  } catch (err) {
    await audit({
      ip,
      action: 'login_failed',
      meta: { reason: 'oidc_callback_invalid', error: (err as Error).message.slice(0, 200) },
    });
    return NextResponse.json({ error: 'callback_invalid' }, { status: 401 });
  }

  let user;
  try {
    user = await findOrCreateUserFromOidc(claims);
  } catch (err) {
    await audit({
      ip,
      action: 'login_failed',
      meta: {
        email: claims.email,
        reason: 'oidc_jit_refused',
        error: (err as Error).message.slice(0, 200),
      },
    });
    return NextResponse.json(
      { error: 'jit_refused', message: (err as Error).message },
      { status: 403 },
    );
  }

  const jti = randomBytes(16).toString('hex');
  const token = signSsoFinishToken({
    uid: user.userId,
    email: claims.email,
    mode: 'oidc',
    jti,
  });

  const finishUrl = new URL(
    '/auth/sso-finish',
    process.env.NEXTAUTH_URL ?? `http://${req.headers.get('host')}`,
  );
  finishUrl.searchParams.set('t', token);
  finishUrl.searchParams.set('next', dest || '/');

  const res = NextResponse.redirect(finishUrl, 303);
  res.cookies.set({
    name: 'ff_oidc_state',
    value: '',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}

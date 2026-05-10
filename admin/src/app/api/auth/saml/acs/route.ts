/**
 * v0.0.35 — SAML Assertion Consumer Service. Auditor's #1.
 *
 * POST /api/auth/saml/acs (form-encoded SAMLResponse from IdP).
 * Verifies the assertion (signature + audience + NotOnOrAfter), JIT-creates
 * or links the User, mints a sso-finish token, and 302s to /auth/sso-finish.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { validateAcs, findOrCreateUserFromSaml } from '@/lib/saml';
import { signSsoFinishToken } from '@/lib/sso-finish-token';
import { audit } from '@/lib/audit';
import { clientIp } from '@/lib/session';

export const runtime = 'nodejs';

export async function POST(req: NextRequest): Promise<Response> {
  const ip = clientIp(req);
  let SAMLResponse = '';
  let RelayState = '';
  try {
    const form = await req.formData();
    SAMLResponse = String(form.get('SAMLResponse') ?? '');
    RelayState = String(form.get('RelayState') ?? '');
  } catch {
    return NextResponse.json({ error: 'bad_form' }, { status: 400 });
  }
  if (!SAMLResponse) {
    return NextResponse.json({ error: 'missing_SAMLResponse' }, { status: 400 });
  }

  // Bind to relay-state cookie to make sure the assertion came from a
  // session our /login route initiated. Defense against stolen-assertion
  // replays from another browser.
  const relayCookie = req.cookies.get('ff_saml_relay')?.value ?? '';
  const [expectedRelay, dest] = relayCookie.split(':');
  if (!expectedRelay || expectedRelay !== RelayState) {
    await audit({ ip, action: 'login_failed', meta: { reason: 'saml_relay_mismatch' } });
    return NextResponse.json({ error: 'relay_mismatch' }, { status: 400 });
  }

  let claims;
  try {
    claims = await validateAcs(SAMLResponse);
  } catch (err) {
    await audit({
      ip,
      action: 'login_failed',
      meta: { reason: 'saml_assertion_invalid', error: (err as Error).message.slice(0, 200) },
    });
    return NextResponse.json({ error: 'assertion_invalid' }, { status: 401 });
  }

  let user;
  try {
    user = await findOrCreateUserFromSaml(claims);
  } catch (err) {
    await audit({
      ip,
      action: 'login_failed',
      meta: {
        email: claims.email,
        reason: 'saml_jit_refused',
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
    mode: 'saml',
    jti,
  });

  const finishUrl = new URL(
    '/auth/sso-finish',
    process.env.NEXTAUTH_URL ?? `http://${req.headers.get('host')}`,
  );
  finishUrl.searchParams.set('t', token);
  finishUrl.searchParams.set('next', dest || '/');

  const res = NextResponse.redirect(finishUrl, 303);
  // Clear the relay cookie now.
  res.cookies.set({
    name: 'ff_saml_relay',
    value: '',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}

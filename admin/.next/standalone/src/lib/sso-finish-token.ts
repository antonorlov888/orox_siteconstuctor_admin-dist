/**
 * v0.0.35 — Short-lived signed token bridging IdP ACS/callback → NextAuth.
 *
 * Flow:
 *   1. SAML ACS / OIDC callback validates the IdP assertion.
 *   2. Looks up or JIT-creates the User row.
 *   3. Mints a sso-finish token (HMAC-SHA256, NEXTAUTH_SECRET, 60s TTL,
 *      one-shot via DB-tracked nonce).
 *   4. Redirects browser to /auth/sso-finish?t=<token>.
 *   5. That page calls NextAuth's signIn('sso-finish', { token }) which
 *      runs the credentials provider's authorize() — see lib/auth.ts.
 *
 * Why this shape, not direct cookie minting? NextAuth's JWT session
 * cookie is signed with NEXTAUTH_SECRET; replicating the cookie format
 * outside NextAuth is fragile across upgrades. Using NextAuth's own
 * credentials path keeps us on the supported API.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SsoFinishPayload {
  uid: string;
  email: string;
  mode: 'saml' | 'oidc';
  exp: number;
  iat: number;
  jti: string;
}

const TTL_SEC = 60;

function secret(): string {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error('sso-finish-token: NEXTAUTH_SECRET missing');
  return s;
}

export function signSsoFinishToken(args: {
  uid: string;
  email: string;
  mode: 'saml' | 'oidc';
  jti: string;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SsoFinishPayload = {
    uid: args.uid,
    email: args.email,
    mode: args.mode,
    iat: now,
    exp: now + TTL_SEC,
    jti: args.jti,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySsoFinishToken(token: string): SsoFinishPayload | null {
  const idx = token.lastIndexOf('.');
  if (idx < 0) return null;
  const body = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expect = createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(expect, 'base64url');
  const b = Buffer.from(sig, 'base64url');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload: SsoFinishPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SsoFinishPayload;
  } catch {
    return null;
  }
  if (payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

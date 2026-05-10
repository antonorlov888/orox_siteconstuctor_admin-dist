/**
 * v0.0.36 — Step-up auth on destructive routes. Auditor's #7.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side primitive. Operator's banks demand that high-impact
 *   actions (delete host, deploy, attach domain, rotate bearer) require
 *   a freshly-completed MFA step within the last N seconds — even if
 *   the user is already signed in. This is the NIST 800-63B "re-prove"
 *   pattern.
 *
 * Cookie: `ff_step_up`, HMAC-SHA256 over { uid, scope, exp }.
 *   - exp: 5 min from issue.
 *   - scope: 'destructive' | 'admin'.
 *   - Verified at the route handler via requireStepUp(scope).
 *
 * Issuer: /api/auth/2fa/step-up POST { code } — verifies a fresh TOTP
 * code (or recovery code) and mints the cookie.
 *
 * Configuration:
 *   FF_REQUIRE_STEP_UP=1     enforce step-up on destructive routes.
 *   FF_STEP_UP_TTL_SEC       override TTL (default 300).
 */

import { NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'node:crypto';

export type StepUpScope = 'destructive' | 'admin';

const COOKIE = 'ff_step_up';
const DEFAULT_TTL_SEC = 5 * 60;

interface Payload {
  uid: string;
  scope: StepUpScope;
  iat: number;
  exp: number;
}

function secret(): string {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error('step-up: NEXTAUTH_SECRET missing');
  return s;
}

export function isStepUpRequired(): boolean {
  return process.env.FF_REQUIRE_STEP_UP === '1';
}

export function stepUpTtlSec(): number {
  const v = Number(process.env.FF_STEP_UP_TTL_SEC ?? DEFAULT_TTL_SEC);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : DEFAULT_TTL_SEC;
}

export function signStepUp(uid: string, scope: StepUpScope): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: Payload = { uid, scope, iat: now, exp: now + stepUpTtlSec() };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyStepUp(token: string | null | undefined): Payload | null {
  if (!token) return null;
  const idx = token.lastIndexOf('.');
  if (idx < 0) return null;
  const body = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expect = createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(expect, 'base64url');
  const b = Buffer.from(sig, 'base64url');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Payload;
  } catch {
    return null;
  }
  if (payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

/**
 * Route-level guard. Returns a 403 NextResponse to short-circuit the
 * handler when step-up is required-but-missing. Returns null when OK.
 *
 *   const denied = requireStepUp(req, userId, 'destructive');
 *   if (denied) return denied;
 */
export function requireStepUp(
  req: Request,
  userId: string,
  scope: StepUpScope,
): NextResponse | null {
  if (!isStepUpRequired()) return null;
  // Read the cookie from the request.
  const cookieHeader = req.headers.get('cookie') ?? '';
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(cookieHeader);
  const token = m ? decodeURIComponent(m[1]!) : null;
  const p = verifyStepUp(token);
  if (!p || p.uid !== userId) {
    return NextResponse.json(
      {
        error: 'step_up_required',
        message:
          'This action requires you to re-enter a 2FA code. POST your TOTP to /api/auth/2fa/step-up first.',
      },
      { status: 403 },
    );
  }
  // Scope check: 'admin' is a stricter scope than 'destructive'.
  if (scope === 'admin' && p.scope !== 'admin') {
    return NextResponse.json({ error: 'step_up_scope_insufficient' }, { status: 403 });
  }
  return null;
}

export const STEP_UP_COOKIE = COOKIE;

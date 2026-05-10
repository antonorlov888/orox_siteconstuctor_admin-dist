// v0.0.80 — investor magic-link + session token.
//
// Two HS256 JWTs, signed with the same per-host secret as
// `lib/token.ts` (FF_TOKEN_SECRET):
//
//   1. magic-link: { kind: 'magic', slug, email, exp }   — 15-minute TTL.
//   2. session:    { kind: 'session', slug, email, nda_at, exp } — 24-hour TTL by default.
//
// Cookie `ff_inv_<slug>` carries the session token. nda_at is the ISO
// timestamp the visitor checked the NDA box; later releases can render
// it back into the audit trail.
//
// Both are bound to slug + email so a leaked token can't be used to
// access another site or impersonate another investor.

import * as crypto from 'node:crypto';
import { loadConfig } from '../config';

const MAGIC_TTL_SECONDS = 15 * 60;
const DEFAULT_SESSION_TTL_HOURS = 24;
const MAX_SESSION_TTL_HOURS = 30 * 24;

export interface MagicClaims {
  kind: 'magic';
  slug: string;
  email: string;
  /** v0.0.81 — set when the visitor ticked the accreditation box at
   *  /login. Carried forward into the session claims when the link is
   *  redeemed at /auth. */
  accredited?: boolean;
  iat: number;
  exp: number;
}
export interface SessionClaims {
  kind: 'session';
  slug: string;
  email: string;
  nda_at: string;
  /** v0.0.81 — set when the visitor checked the accreditation box at login.
   *  Absent when the deal didn't ask for it. ISO-8601. */
  accredited_at?: string;
  iat: number;
  exp: number;
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function sign(claimsObj: object): string {
  const cfg = loadConfig();
  const header = { alg: 'HS256', typ: 'JWT' };
  const h = b64url(JSON.stringify(header));
  const p = b64url(JSON.stringify(claimsObj));
  const sig = b64url(crypto.createHmac('sha256', cfg.tokenSecret).update(`${h}.${p}`).digest());
  return `${h}.${p}.${sig}`;
}

function verify<T>(token: string): { ok: true; claims: T } | { ok: false; error: string } {
  const cfg = loadConfig();
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'malformed' };
  const [h, p, s] = parts;
  const expected = b64url(crypto.createHmac('sha256', cfg.tokenSecret).update(`${h}.${p}`).digest());
  const a = Buffer.from(s); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, error: 'bad_signature' };
  let claims: T;
  try { claims = JSON.parse(b64urlDecode(p).toString('utf8')) as T; } catch { return { ok: false, error: 'bad_claims' }; }
  return { ok: true, claims };
}

export function signMagicLink(slug: string, email: string, opts: { accredited?: boolean } = {}): { token: string; expires_in: number } {
  const now = Math.floor(Date.now() / 1000);
  const claims: MagicClaims = {
    kind: 'magic', slug, email: email.toLowerCase(),
    iat: now, exp: now + MAGIC_TTL_SECONDS,
  };
  if (opts.accredited) claims.accredited = true;
  return { token: sign(claims), expires_in: MAGIC_TTL_SECONDS };
}

export function verifyMagicLink(token: string, expected: { slug: string }): { ok: true; claims: MagicClaims } | { ok: false; error: string } {
  const v = verify<MagicClaims>(token);
  if (!v.ok) return v;
  const c = v.claims;
  const now = Math.floor(Date.now() / 1000);
  if (c.kind !== 'magic') return { ok: false, error: 'wrong_kind' };
  if (c.exp < now) return { ok: false, error: 'expired' };
  if (c.slug !== expected.slug) return { ok: false, error: 'slug_mismatch' };
  return { ok: true, claims: c };
}

export interface SignSessionOpts {
  ttlHours?: number;
  /** v0.0.81 — pass through when the visitor accreditation-attested at
   *  login. Stored as `accredited_at` on the session claim. Absent when
   *  the deal does not require accreditation. */
  accredited?: boolean;
}

export function signSession(
  slug: string,
  email: string,
  opts: SignSessionOpts = {},
): { token: string; expires_in: number } {
  const ttl = Math.max(1, Math.min(opts.ttlHours ?? DEFAULT_SESSION_TTL_HOURS, MAX_SESSION_TTL_HOURS)) * 3600;
  const now = Math.floor(Date.now() / 1000);
  const nowIso = new Date().toISOString();
  const claims: SessionClaims = {
    kind: 'session', slug, email: email.toLowerCase(),
    nda_at: nowIso,
    iat: now, exp: now + ttl,
  };
  if (opts.accredited) claims.accredited_at = nowIso;
  return { token: sign(claims), expires_in: ttl };
}

export function verifySession(token: string, expected: { slug: string }): { ok: true; claims: SessionClaims } | { ok: false; error: string } {
  const v = verify<SessionClaims>(token);
  if (!v.ok) return v;
  const c = v.claims;
  const now = Math.floor(Date.now() / 1000);
  if (c.kind !== 'session') return { ok: false, error: 'wrong_kind' };
  if (c.exp < now) return { ok: false, error: 'expired' };
  if (c.slug !== expected.slug) return { ok: false, error: 'slug_mismatch' };
  return { ok: true, claims: c };
}

export const TOKEN_TTLS = {
  MAGIC_TTL_SECONDS,
  DEFAULT_SESSION_TTL_HOURS,
  MAX_SESSION_TTL_HOURS,
};

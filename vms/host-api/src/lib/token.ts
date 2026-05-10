import * as crypto from 'node:crypto';
import { loadConfig } from '../config';

// HS256 JWT. Two purposes:
//   "stream"  — single-use, 60s TTL. Stream the raw PDF once.
//   "viewer"  — multi-use within session, 5min TTL. Lets the image-based
//               viewer request page 1, page 2, etc. without re-minting.
// In-memory used-nonce Set is acceptable for MVP — restart invalidates in flight tokens.

export type TokenPurpose = 'stream' | 'viewer';

/** v0.0.77 — embedded watermark mode. Mirrors shared/blocks.ts WatermarkMode
 *  but kept as a string union here so token.ts has zero shared/ imports
 *  (it ships with the host-api bundle, which can't see admin shims). */
export type TokenWatermarkMode = 'off' | 'corner' | 'compliance';

export interface StreamTokenClaims {
  slug: string;
  did: string;   // document id
  sid: string;   // session id (client-generated, opaque to us)
  nonce: string; // random
  purpose?: TokenPurpose; // default 'stream' for back-compat
  iat: number;   // epoch seconds
  exp: number;   // epoch seconds
  /** v0.0.77 — viewer email (or 'anonymous@<ip-mask>') for watermarking. */
  ve?: string;
  /** v0.0.77 — masked viewer IP (last octet redacted: 91.234.56.x). */
  vip?: string;
  /** v0.0.77 — watermark mode bound to this token. Pinned at mint time so
   *  a config change mid-session doesn't retroactively un-watermark. */
  wm?: TokenWatermarkMode;
}

export interface ViewerInfo {
  email?: string;
  ipMasked?: string;
  watermark?: TokenWatermarkMode;
}

const TTL_STREAM_SECONDS = 60;
const TTL_VIEWER_SECONDS = 300;
const TTL_SECONDS = TTL_STREAM_SECONDS; // back-compat export
const usedNonces = new Set<string>();
// Periodic GC — drop nonces older than 2*TTL. We store nonce -> exp via a side map.
const nonceExp = new Map<string, number>();

function gcNonces(now: number) {
  // Amortized cleanup; called on every verify.
  for (const [n, exp] of nonceExp) {
    if (exp < now) { nonceExp.delete(n); usedNonces.delete(n); }
  }
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export interface SignedStreamToken {
  token: string;
  /** Seconds until expiry (matches TTL_SECONDS). */
  expires_in: number;
  /** Absolute expiry as an ISO-8601 string. Preferred by the viewer so it
   *  can show "this link expired, refresh the page" instead of racing the
   *  clock. */
  expires_at: string;
}

export function signStreamToken(
  slug: string,
  documentId: string,
  sessionId: string,
  purpose: TokenPurpose = 'stream',
  viewer: ViewerInfo = {},
): SignedStreamToken {
  const cfg = loadConfig();
  const now = Math.floor(Date.now() / 1000);
  const ttl = purpose === 'viewer' ? TTL_VIEWER_SECONDS : TTL_STREAM_SECONDS;
  const exp = now + ttl;
  const claims: StreamTokenClaims = {
    slug, did: documentId, sid: sessionId,
    nonce: crypto.randomBytes(16).toString('hex'),
    purpose,
    iat: now, exp,
  };
  // Only embed viewer fields when present; keeps tokens for non-watermarked
  // sites byte-equivalent to their pre-v0.0.77 shape.
  if (viewer.email) claims.ve = viewer.email;
  if (viewer.ipMasked) claims.vip = viewer.ipMasked;
  if (viewer.watermark && viewer.watermark !== 'off') claims.wm = viewer.watermark;
  const header = { alg: 'HS256', typ: 'JWT' };
  const h = b64url(JSON.stringify(header));
  const p = b64url(JSON.stringify(claims));
  const sig = b64url(crypto.createHmac('sha256', cfg.tokenSecret).update(`${h}.${p}`).digest());
  return {
    token: `${h}.${p}.${sig}`,
    expires_in: ttl,
    expires_at: new Date(exp * 1000).toISOString(),
  };
}

export type VerifyResult = { ok: true; claims: StreamTokenClaims } | { ok: false; error: string };

export function verifyStreamToken(token: string, expected: { slug: string; documentId: string }): VerifyResult {
  const cfg = loadConfig();
  const now = Math.floor(Date.now() / 1000);
  gcNonces(now);
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'malformed' };
  const [h, p, s] = parts;
  const expected_sig = b64url(crypto.createHmac('sha256', cfg.tokenSecret).update(`${h}.${p}`).digest());
  const a = Buffer.from(s); const b = Buffer.from(expected_sig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, error: 'bad_signature' };

  let claims: StreamTokenClaims;
  try {
    claims = JSON.parse(b64urlDecode(p).toString('utf8')) as StreamTokenClaims;
  } catch {
    return { ok: false, error: 'bad_claims' };
  }
  if (claims.exp < now) return { ok: false, error: 'expired' };
  if (claims.slug !== expected.slug) return { ok: false, error: 'slug_mismatch' };
  if (claims.did !== expected.documentId) return { ok: false, error: 'doc_mismatch' };

  // 'viewer' tokens are multi-use within their TTL. 'stream' (default, legacy)
  // tokens are single-use: the nonce is consumed on first verify.
  const purpose = claims.purpose ?? 'stream';
  if (purpose === 'stream') {
    if (usedNonces.has(claims.nonce)) return { ok: false, error: 'reused' };
    usedNonces.add(claims.nonce);
    nonceExp.set(claims.nonce, claims.exp + TTL_STREAM_SECONDS);
  }

  return { ok: true, claims };
}

// For tests only — reset internal state between runs.
export function _resetTokenState(): void {
  usedNonces.clear();
  nonceExp.clear();
}

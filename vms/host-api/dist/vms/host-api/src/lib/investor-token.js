"use strict";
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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOKEN_TTLS = void 0;
exports.signMagicLink = signMagicLink;
exports.verifyMagicLink = verifyMagicLink;
exports.signSession = signSession;
exports.verifySession = verifySession;
const crypto = __importStar(require("node:crypto"));
const config_1 = require("../config");
const MAGIC_TTL_SECONDS = 15 * 60;
const DEFAULT_SESSION_TTL_HOURS = 24;
const MAX_SESSION_TTL_HOURS = 30 * 24;
function b64url(buf) {
    return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function b64urlDecode(s) {
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}
function sign(claimsObj) {
    const cfg = (0, config_1.loadConfig)();
    const header = { alg: 'HS256', typ: 'JWT' };
    const h = b64url(JSON.stringify(header));
    const p = b64url(JSON.stringify(claimsObj));
    const sig = b64url(crypto.createHmac('sha256', cfg.tokenSecret).update(`${h}.${p}`).digest());
    return `${h}.${p}.${sig}`;
}
function verify(token) {
    const cfg = (0, config_1.loadConfig)();
    const parts = token.split('.');
    if (parts.length !== 3)
        return { ok: false, error: 'malformed' };
    const [h, p, s] = parts;
    const expected = b64url(crypto.createHmac('sha256', cfg.tokenSecret).update(`${h}.${p}`).digest());
    const a = Buffer.from(s);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
        return { ok: false, error: 'bad_signature' };
    let claims;
    try {
        claims = JSON.parse(b64urlDecode(p).toString('utf8'));
    }
    catch {
        return { ok: false, error: 'bad_claims' };
    }
    return { ok: true, claims };
}
function signMagicLink(slug, email, opts = {}) {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
        kind: 'magic', slug, email: email.toLowerCase(),
        iat: now, exp: now + MAGIC_TTL_SECONDS,
    };
    if (opts.accredited)
        claims.accredited = true;
    return { token: sign(claims), expires_in: MAGIC_TTL_SECONDS };
}
function verifyMagicLink(token, expected) {
    const v = verify(token);
    if (!v.ok)
        return v;
    const c = v.claims;
    const now = Math.floor(Date.now() / 1000);
    if (c.kind !== 'magic')
        return { ok: false, error: 'wrong_kind' };
    if (c.exp < now)
        return { ok: false, error: 'expired' };
    if (c.slug !== expected.slug)
        return { ok: false, error: 'slug_mismatch' };
    return { ok: true, claims: c };
}
function signSession(slug, email, opts = {}) {
    const ttl = Math.max(1, Math.min(opts.ttlHours ?? DEFAULT_SESSION_TTL_HOURS, MAX_SESSION_TTL_HOURS)) * 3600;
    const now = Math.floor(Date.now() / 1000);
    const nowIso = new Date().toISOString();
    const claims = {
        kind: 'session', slug, email: email.toLowerCase(),
        nda_at: nowIso,
        iat: now, exp: now + ttl,
    };
    if (opts.accredited)
        claims.accredited_at = nowIso;
    return { token: sign(claims), expires_in: ttl };
}
function verifySession(token, expected) {
    const v = verify(token);
    if (!v.ok)
        return v;
    const c = v.claims;
    const now = Math.floor(Date.now() / 1000);
    if (c.kind !== 'session')
        return { ok: false, error: 'wrong_kind' };
    if (c.exp < now)
        return { ok: false, error: 'expired' };
    if (c.slug !== expected.slug)
        return { ok: false, error: 'slug_mismatch' };
    return { ok: true, claims: c };
}
exports.TOKEN_TTLS = {
    MAGIC_TTL_SECONDS,
    DEFAULT_SESSION_TTL_HOURS,
    MAX_SESSION_TTL_HOURS,
};
//# sourceMappingURL=investor-token.js.map
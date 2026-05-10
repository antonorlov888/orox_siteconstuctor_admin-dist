"use strict";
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
exports.signStreamToken = signStreamToken;
exports.verifyStreamToken = verifyStreamToken;
exports._resetTokenState = _resetTokenState;
const crypto = __importStar(require("node:crypto"));
const config_1 = require("../config");
const TTL_STREAM_SECONDS = 60;
const TTL_VIEWER_SECONDS = 300;
const TTL_SECONDS = TTL_STREAM_SECONDS; // back-compat export
const usedNonces = new Set();
// Periodic GC — drop nonces older than 2*TTL. We store nonce -> exp via a side map.
const nonceExp = new Map();
function gcNonces(now) {
    // Amortized cleanup; called on every verify.
    for (const [n, exp] of nonceExp) {
        if (exp < now) {
            nonceExp.delete(n);
            usedNonces.delete(n);
        }
    }
}
function b64url(buf) {
    return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function b64urlDecode(s) {
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}
function signStreamToken(slug, documentId, sessionId, purpose = 'stream', viewer = {}) {
    const cfg = (0, config_1.loadConfig)();
    const now = Math.floor(Date.now() / 1000);
    const ttl = purpose === 'viewer' ? TTL_VIEWER_SECONDS : TTL_STREAM_SECONDS;
    const exp = now + ttl;
    const claims = {
        slug, did: documentId, sid: sessionId,
        nonce: crypto.randomBytes(16).toString('hex'),
        purpose,
        iat: now, exp,
    };
    // Only embed viewer fields when present; keeps tokens for non-watermarked
    // sites byte-equivalent to their pre-v0.0.77 shape.
    if (viewer.email)
        claims.ve = viewer.email;
    if (viewer.ipMasked)
        claims.vip = viewer.ipMasked;
    if (viewer.watermark && viewer.watermark !== 'off')
        claims.wm = viewer.watermark;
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
function verifyStreamToken(token, expected) {
    const cfg = (0, config_1.loadConfig)();
    const now = Math.floor(Date.now() / 1000);
    gcNonces(now);
    const parts = token.split('.');
    if (parts.length !== 3)
        return { ok: false, error: 'malformed' };
    const [h, p, s] = parts;
    const expected_sig = b64url(crypto.createHmac('sha256', cfg.tokenSecret).update(`${h}.${p}`).digest());
    const a = Buffer.from(s);
    const b = Buffer.from(expected_sig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
        return { ok: false, error: 'bad_signature' };
    let claims;
    try {
        claims = JSON.parse(b64urlDecode(p).toString('utf8'));
    }
    catch {
        return { ok: false, error: 'bad_claims' };
    }
    if (claims.exp < now)
        return { ok: false, error: 'expired' };
    if (claims.slug !== expected.slug)
        return { ok: false, error: 'slug_mismatch' };
    if (claims.did !== expected.documentId)
        return { ok: false, error: 'doc_mismatch' };
    // 'viewer' tokens are multi-use within their TTL. 'stream' (default, legacy)
    // tokens are single-use: the nonce is consumed on first verify.
    const purpose = claims.purpose ?? 'stream';
    if (purpose === 'stream') {
        if (usedNonces.has(claims.nonce))
            return { ok: false, error: 'reused' };
        usedNonces.add(claims.nonce);
        nonceExp.set(claims.nonce, claims.exp + TTL_STREAM_SECONDS);
    }
    return { ok: true, claims };
}
// For tests only — reset internal state between runs.
function _resetTokenState() {
    usedNonces.clear();
    nonceExp.clear();
}
//# sourceMappingURL=token.js.map
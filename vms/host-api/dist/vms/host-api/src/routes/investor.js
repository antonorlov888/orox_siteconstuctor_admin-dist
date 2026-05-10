"use strict";
// v0.0.80 — investor portal HTTP surface.
//
//   POST /sites/:slug/investor/login   { email }            → public, rate-limited
//                                                            mints magic link if email is on the list
//   GET  /sites/:slug/investor/auth?t=<magic>               → public; sets session cookie + 302
//   GET  /sites/:slug/investor/me                            → public; reads cookie
//   POST /sites/:slug/investor/logout                        → clears cookie
//
// Admin (bearer-protected):
//   GET   /sites/:slug/investor/list                          → list emails
//   POST  /sites/:slug/investor/list      { email }           → add
//   DELETE/sites/:slug/investor/list/:email                   → remove
//   POST  /sites/:slug/investor/preview-link  { email }       → mint magic link the GP forwards manually
//
// SMTP delivery is deliberately NOT here. The host VM never reaches out. The
// admin/operator gets the link from /preview-link and emails it manually
// through whatever they already use (or wires SMTP themselves later).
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
exports.investorRoutes = investorRoutes;
const path = __importStar(require("node:path"));
const fs = __importStar(require("node:fs"));
const config_1 = require("../config");
const investor_token_1 = require("../lib/investor-token");
const investors_1 = require("../lib/investors");
const audit_1 = require("../lib/audit");
const watermark_1 = require("../lib/watermark");
const cookieName = (slug) => `ff_inv_${slug}`;
// 5 logins per minute per masked IP per slug.
const RATE = { windowMs: 60_000, max: 5 };
const buckets = new Map();
function rateOk(key) {
    const now = Date.now();
    const b = buckets.get(key);
    if (!b || b.resetAt < now) {
        buckets.set(key, { count: 1, resetAt: now + RATE.windowMs });
        return true;
    }
    if (b.count >= RATE.max)
        return false;
    b.count++;
    return true;
}
function readPortal(slug) {
    const cfg = (0, config_1.loadConfig)();
    const p = path.join(cfg.sitesDir, slug, 'config.json');
    try {
        const data = JSON.parse(fs.readFileSync(p, 'utf8'));
        const ip = data.investor_portal || {};
        const ttl = typeof ip.session_ttl_hours === 'number' && ip.session_ttl_hours > 0 ? ip.session_ttl_hours : investor_token_1.TOKEN_TTLS.DEFAULT_SESSION_TTL_HOURS;
        return {
            enabled: ip.enabled === true,
            ttlHours: ttl,
            requireAccreditation: ip.require_accreditation === true,
            hasAccreditationText: !!ip.accreditation_text,
        };
    }
    catch {
        return { enabled: false, ttlHours: investor_token_1.TOKEN_TTLS.DEFAULT_SESSION_TTL_HOURS, requireAccreditation: false, hasAccreditationText: false };
    }
}
function setSessionCookie(reply, slug, token, expiresInSeconds) {
    const parts = [
        `${cookieName(slug)}=${token}`,
        `Max-Age=${expiresInSeconds}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
    ];
    // Set Secure when the request was forwarded over HTTPS by nginx; we
    // can't read the original scheme reliably, so default to Secure when
    // not in dev. Operators running over plain HTTP set FF_INVESTOR_INSECURE=1.
    if (process.env.FF_INVESTOR_INSECURE !== '1')
        parts.push('Secure');
    reply.header('Set-Cookie', parts.join('; '));
}
function clearSessionCookie(reply, slug) {
    const parts = [
        `${cookieName(slug)}=`,
        'Max-Age=0',
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
    ];
    if (process.env.FF_INVESTOR_INSECURE !== '1')
        parts.push('Secure');
    reply.header('Set-Cookie', parts.join('; '));
}
function readCookie(req, slug) {
    const raw = (req.headers.cookie || '');
    if (!raw)
        return undefined;
    const want = `${cookieName(slug)}=`;
    for (const piece of raw.split(';')) {
        const t = piece.trim();
        if (t.startsWith(want))
            return t.slice(want.length);
    }
    return undefined;
}
async function investorRoutes(app) {
    app.post('/sites/:slug/investor/login', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const portal = readPortal(slug);
        if (!portal.enabled) {
            reply.code(404);
            return { error: 'portal_disabled' };
        }
        const ipMasked = (0, watermark_1.maskIp)(req.ip);
        if (!rateOk(`${slug}|${ipMasked}`)) {
            reply.code(429);
            return { error: 'rate_limited' };
        }
        const body = (req.body || {});
        const email = (body.email || '').toString().trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            reply.code(400);
            return { error: 'invalid_email' };
        }
        // v0.0.81 — when the deal requires accreditation, refuse opaquely if
        // the box isn't checked. We still return 400 (not 200) so the form
        // can show a real "please tick the box" instead of the opaque
        // "we may have sent something" message.
        if (portal.requireAccreditation && body.accreditation !== true) {
            reply.code(400);
            return { error: 'accreditation_required' };
        }
        // We deliberately return the same shape regardless of whether the
        // email is on the list — prevents enumeration of the investor roster.
        // The GP sees the actual hit/miss in the audit log.
        const onList = await (0, investors_1.isInvestor)(slug, email);
        const accredited = body.accreditation === true;
        (0, audit_1.audit)({
            ts: new Date().toISOString(),
            route: 'POST /sites/:slug/investor/login',
            slug,
            actor_ip: req.ip || 'unknown',
            status: 200,
            note: onList
                ? `magic_minted email=${email}${accredited ? ' accredited=true' : ''}`
                : `magic_skipped email=${email} (not on list)`,
        });
        if (!onList) {
            // Pretend we sent something. Do not echo the email back so a
            // typo gets the same response as a real email.
            return { ok: true };
        }
        // v0.0.81 — pass the accreditation flag through to the magic claim
        // so it propagates into the session at /auth time.
        const { token } = (0, investor_token_1.signMagicLink)(slug, email, { accredited });
        void token;
        // GP gets the link by polling /preview-link or via the audit; the
        // public response stays opaque on purpose.
        return { ok: true };
        // (We do NOT echo the token to the public caller — operators retrieve
        // it via the bearer-protected /preview-link endpoint.)
    });
    app.get('/sites/:slug/investor/auth', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const portal = readPortal(slug);
        if (!portal.enabled) {
            reply.code(404);
            return { error: 'portal_disabled' };
        }
        const t = (req.query?.t || '').toString();
        if (!t) {
            reply.code(400);
            return { error: 'missing_token' };
        }
        const v = (0, investor_token_1.verifyMagicLink)(t, { slug });
        if (!v.ok) {
            reply.code(403);
            return { error: `magic_${v.error}` };
        }
        // Confirm the email is still on the list (operator might have
        // removed access since the link was minted).
        const onList = await (0, investors_1.isInvestor)(slug, v.claims.email);
        if (!onList) {
            reply.code(403);
            return { error: 'email_revoked' };
        }
        const { token, expires_in } = (0, investor_token_1.signSession)(slug, v.claims.email, {
            ttlHours: portal.ttlHours,
            accredited: v.claims.accredited === true,
        });
        setSessionCookie(reply, slug, token, expires_in);
        (0, audit_1.audit)({
            ts: new Date().toISOString(),
            route: 'GET /sites/:slug/investor/auth',
            slug,
            actor_ip: req.ip || 'unknown',
            status: 302,
            note: `session_minted email=${v.claims.email}${v.claims.accredited ? ' accredited=true' : ''}`,
        });
        reply.redirect('/');
    });
    app.get('/sites/:slug/investor/me', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const t = readCookie(req, slug);
        if (!t) {
            reply.code(401);
            return { authenticated: false };
        }
        const v = (0, investor_token_1.verifySession)(t, { slug });
        if (!v.ok) {
            reply.code(401);
            return { authenticated: false, error: v.error };
        }
        // Re-check membership — operator may have revoked.
        const onList = await (0, investors_1.isInvestor)(slug, v.claims.email);
        if (!onList) {
            clearSessionCookie(reply, slug);
            reply.code(401);
            return { authenticated: false, error: 'email_revoked' };
        }
        reply.header('Cache-Control', 'private, no-store');
        return {
            authenticated: true,
            email: v.claims.email,
            exp: v.claims.exp,
            // v0.0.81 — surface the attestation timestamps so the renderer
            // can show "logged in as <email> · accredited <date>" in headers.
            nda_at: v.claims.nda_at,
            accredited_at: v.claims.accredited_at,
        };
    });
    app.post('/sites/:slug/investor/logout', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        clearSessionCookie(reply, slug);
        return { ok: true };
    });
    // ---- Admin (bearer) endpoints ---------------------------------------
    app.get('/sites/:slug/investor/list', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const emails = await (0, investors_1.listInvestors)(slug);
        return { emails };
    });
    app.post('/sites/:slug/investor/list', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        try {
            const ev = await (0, investors_1.addInvestor)(slug, ((req.body || {}).email || '').toString());
            return ev;
        }
        catch (e) {
            reply.code(400);
            return { error: e.message };
        }
    });
    app.delete('/sites/:slug/investor/list/:email', async (req, reply) => {
        const { slug, email } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        try {
            const ev = await (0, investors_1.removeInvestor)(slug, decodeURIComponent(email));
            return ev;
        }
        catch (e) {
            reply.code(400);
            return { error: e.message };
        }
    });
    app.post('/sites/:slug/investor/preview-link', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const email = ((req.body || {}).email || '').toString().trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            reply.code(400);
            return { error: 'invalid_email' };
        }
        const onList = await (0, investors_1.isInvestor)(slug, email);
        if (!onList) {
            reply.code(404);
            return { error: 'not_on_list' };
        }
        const { token, expires_in } = (0, investor_token_1.signMagicLink)(slug, email);
        // The link the operator forwards. They append host+/sites/<slug> to it
        // because we don't know the public domain at this layer.
        const path_ = `/sites/${encodeURIComponent(slug)}/investor/auth?t=${encodeURIComponent(token)}`;
        return { token, path: path_, expires_in };
    });
}
//# sourceMappingURL=investor.js.map
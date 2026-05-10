"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAuth = registerAuth;
const node_crypto_1 = require("node:crypto");
const config_1 = require("../config");
// Constant-time string compare for bearer tokens. Uses node's crypto so
// the comparison time is independent of input length AND of where the
// first differing byte lives. The earlier home-rolled XOR loop returned
// `false` immediately when `a.length !== b.length`, which leaks the
// expected-token length over response timing.
function timingSafeEqual(a, b) {
    const ab = Buffer.from(a, 'utf8');
    const bb = Buffer.from(b, 'utf8');
    if (ab.length !== bb.length) {
        // Run a constant-time compare anyway so the wrong-length path costs
        // the same wall-clock time as the equal-length path.
        (0, node_crypto_1.timingSafeEqual)(bb, bb);
        return false;
    }
    return (0, node_crypto_1.timingSafeEqual)(ab, bb);
}
// Public-path matcher for `GET /sites/<slug>/documents/<id>/token` — the
// viewer running in the visitor's browser has no bearer, so this endpoint
// is protected by a Referer gate inside the route handler instead.
// See BUG A in Stage 3b: viewer mints a fresh short-lived token on page
// load, then streams from /pdf-stream with it.
const TOKEN_PATH_RE = /^\/sites\/[a-z0-9][a-z0-9-]{0,62}\/documents\/[A-Za-z0-9_-]{1,64}\/token(\?|$)/;
// v0.0.78 — viewer event beacon. Public visitors hit this with the
// 'viewer'-purpose token they already minted; the route handler enforces
// the same Referer + HS256 gate as /pdf-page.
const EVENT_PATH_RE = /^\/sites\/[a-z0-9][a-z0-9-]{0,62}\/documents\/[A-Za-z0-9_-]{1,64}\/event(\?|$)/;
// v0.0.79 — Q&A inbox. POST /qa creates a question (rate-limited inside the
// route), GET /qa returns the public scrubbed thread list. Bearer-only paths
// (/qa/:qid/answer, /qa/:qid/status) stay protected by the default flow.
const QA_PUBLIC_RE = /^\/sites\/[a-z0-9][a-z0-9-]{0,62}\/qa(\?|$|\/$)/;
// v0.0.80 — investor portal public surface (login, auth callback, me, logout).
// The admin investor list paths (POST/DELETE /investor/list, /preview-link)
// stay bearer-protected via the default flow.
const INVESTOR_PUBLIC_RE = /^\/sites\/[a-z0-9][a-z0-9-]{0,62}\/investor\/(login|auth|me|logout)(\?|$|\/$)/;
// v0.0.82 — capital tracker per-LP read-back. Public visitors hit it with
// the investor session cookie; the route enforces session validity itself.
const CAPITAL_PUBLIC_RE = /^\/sites\/[a-z0-9][a-z0-9-]{0,62}\/capital\/me(\?|$|\/$)/;
// v0.0.111 — combo visitor analytics. POST /sites/:slug/_visit is hit
// from the renderer-injected page script on every page load; bearer is
// not available in a public visitor's browser. The handler itself
// rate-limits per (slug, ip).
const VISIT_PUBLIC_RE = /^\/sites\/[a-z0-9][a-z0-9-]{0,62}\/_visit(\?|$|\/$)/;
function registerAuth(app) {
    app.addHook('onRequest', async (req, reply) => {
        // healthz is the single unauthenticated endpoint — used by systemd/nginx status checks.
        if (req.url === '/healthz')
            return;
        // /pdf-stream + /pdf-page + /pdf-search use their own signed-token gate
        // (token.ts), not bearer auth. Public visitors hit these; bearer would
        // be wrong. /pdf-search (v0.4.1) reuses the 'viewer' purpose token
        // that /pdf-page already issues, so the same Referer + HS256 checks
        // apply inside the route handler.
        if (req.url.startsWith('/pdf-stream'))
            return;
        if (req.url.startsWith('/pdf-page'))
            return;
        if (req.url.startsWith('/pdf-search'))
            return;
        // Public token-mint for the PDF viewer. The route handler still enforces
        // a Referer check against the site's configured server_name (same gate
        // as /pdf-stream), and the mint + stream roundtrip uses the existing
        // 60s-TTL + single-use-nonce signed-token contract.
        if (req.method === 'GET' && TOKEN_PATH_RE.test(req.url))
            return;
        // v0.0.78 — viewer beacon (page-dwell, view-started/finished). Same
        // Referer + token gate as /pdf-page, enforced inside the route handler.
        if (req.method === 'POST' && EVENT_PATH_RE.test(req.url))
            return;
        // v0.0.79 — Q&A public endpoints (submit + read). POST is rate-limited
        // and validated; GET returns a scrubbed view with no IPs. Admin POSTs
        // (/answer, /status) still require a bearer.
        if ((req.method === 'POST' || req.method === 'GET') && QA_PUBLIC_RE.test(req.url))
            return;
        // v0.0.80 — investor portal public surface. login + auth + me + logout
        // are all session-cookie based; admin list management stays bearer-only.
        if ((req.method === 'POST' || req.method === 'GET') && INVESTOR_PUBLIC_RE.test(req.url))
            return;
        // v0.0.82 — capital tracker per-LP read endpoint. The route itself
        // enforces session-cookie auth + filters to the requesting LP.
        if (req.method === 'GET' && CAPITAL_PUBLIC_RE.test(req.url))
            return;
        // v0.0.111 — combo visitor analytics beacon. Public POST from the
        // renderer-injected page script. Per-(slug, ip) rate limit lives in
        // the handler.
        if (req.method === 'POST' && VISIT_PUBLIC_RE.test(req.url))
            return;
        const cfg = (0, config_1.loadConfig)();
        const hdr = req.headers['authorization'];
        if (!cfg.bearer) {
            reply.code(503).send({ error: 'bearer_not_configured' });
            return reply;
        }
        if (typeof hdr !== 'string' || !hdr.startsWith('Bearer ')) {
            reply.code(401).send({ error: 'missing_bearer' });
            return reply;
        }
        const presented = hdr.slice('Bearer '.length).trim();
        if (!timingSafeEqual(presented, cfg.bearer)) {
            reply.code(401).send({ error: 'invalid_bearer' });
            return reply;
        }
    });
}
//# sourceMappingURL=auth.js.map
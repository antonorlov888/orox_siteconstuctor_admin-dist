"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAuth = registerAuth;
const config_1 = require("../config");
// Constant-time string compare for bearer tokens.
function timingSafeEqual(a, b) {
    if (a.length !== b.length)
        return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++)
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}
// Public-path matcher for `GET /sites/<slug>/documents/<id>/token` — the
// viewer running in the visitor's browser has no bearer, so this endpoint
// is protected by a Referer gate inside the route handler instead.
// See BUG A in Stage 3b: viewer mints a fresh short-lived token on page
// load, then streams from /pdf-stream with it.
const TOKEN_PATH_RE = /^\/sites\/[a-z0-9][a-z0-9-]{0,62}\/documents\/[A-Za-z0-9_-]{1,64}\/token(\?|$)/;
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
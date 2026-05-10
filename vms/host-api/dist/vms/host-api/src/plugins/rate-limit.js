"use strict";
/**
 * v0.0.38 — Host-api per-identity rate limit. Auditor's #39.
 *
 * SCOPE NOTE (vendor-vs-customer):
 *   Customer-side. host-api binds 127.0.0.1:3001 and is reached only via
 *   the admin's SSH tunnel; nginx already rate-limits public surfaces
 *   (/pdf-stream, /pdf-page). This plugin adds a SECOND rate limit
 *   identified by bearer hash, not source IP — so a compromised admin
 *   that holds the bearer can't burn through the host's CPU/disk.
 *
 *   Defaults (override via env on the host VM):
 *     PUT /sites/:slug                       60/min  (FF_RL_PUT_SITE)
 *     PUT /sites/:slug/documents/:id         20/min  (FF_RL_PUT_DOC)
 *     POST /self-update                       5/min  (FF_RL_SELF_UPDATE)
 *     <any other authenticated path>        300/min  (FF_RL_DEFAULT)
 *
 *   Identity: SHA-256 of the presented bearer (so we don't keep the
 *   plaintext bearer in memory). Per-identity buckets are kept in a
 *   simple Map; on overflow we evict the oldest. Reset on process restart.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerRateLimit = registerRateLimit;
exports._resetRateLimitForTest = _resetRateLimitForTest;
const node_crypto_1 = require("node:crypto");
const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;
const RULES = [
    {
        test: (req) => req.method === 'PUT' && /^\/sites\/[^/]+\/documents\//.test(req.url),
        envVar: 'FF_RL_PUT_DOC',
        defaultMax: 20,
    },
    {
        test: (req) => req.method === 'PUT' && /^\/sites\/[^/]+(\?|$)/.test(req.url),
        envVar: 'FF_RL_PUT_SITE',
        defaultMax: 60,
    },
    {
        test: (req) => req.method === 'POST' && req.url.startsWith('/self-update'),
        envVar: 'FF_RL_SELF_UPDATE',
        defaultMax: 5,
    },
];
const DEFAULT_MAX = Number(process.env.FF_RL_DEFAULT ?? 300);
const buckets = new Map();
function maxFor(req) {
    for (const r of RULES) {
        if (r.test(req)) {
            const v = Number(process.env[r.envVar] ?? r.defaultMax);
            return Number.isFinite(v) && v > 0 ? Math.floor(v) : r.defaultMax;
        }
    }
    return DEFAULT_MAX;
}
function identity(req) {
    const auth = req.headers['authorization'] ?? '';
    const m = /^Bearer\s+(.+)$/.exec(auth);
    if (!m)
        return null;
    return (0, node_crypto_1.createHash)('sha256').update(m[1]).digest('base64url').slice(0, 24);
}
function evictIfFull() {
    if (buckets.size < MAX_KEYS)
        return;
    // Drop a random key — simple and bounded.
    const k = buckets.keys().next().value;
    if (k != null)
        buckets.delete(k);
}
function registerRateLimit(app) {
    app.addHook('onRequest', async (req, reply) => {
        if (req.url === '/healthz')
            return;
        // /pdf-stream + /pdf-page have their own token gate; rate-limit at
        // nginx layer for those. We only meter authenticated bearer paths here.
        const id = identity(req);
        if (!id)
            return;
        const max = maxFor(req);
        const key = `${id}:${req.method}:${req.routeOptions?.url ?? req.url}`;
        const now = Date.now();
        let b = buckets.get(key);
        if (!b || now - b.windowStart > WINDOW_MS) {
            evictIfFull();
            b = { windowStart: now, count: 0 };
            buckets.set(key, b);
        }
        b.count++;
        if (b.count > max) {
            reply.code(429);
            reply.header('retry-after', '60');
            reply.header('x-ratelimit-limit', String(max));
            reply.header('x-ratelimit-remaining', '0');
            return reply.send({ error: 'rate_limited', retry_after_sec: 60 });
        }
        reply.header('x-ratelimit-limit', String(max));
        reply.header('x-ratelimit-remaining', String(Math.max(0, max - b.count)));
    });
}
/** Test helper: drain buckets between cases. */
function _resetRateLimitForTest() {
    buckets.clear();
}
//# sourceMappingURL=rate-limit.js.map
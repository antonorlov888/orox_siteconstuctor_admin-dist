"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.visitsRoutes = visitsRoutes;
const config_1 = require("../config");
const visits_1 = require("../lib/visits");
// 60 visits per minute per slug per ip — aggressive enough to throttle a
// single misbehaving client without dropping legit page-by-page nav.
const RATE = { windowMs: 60_000, max: 60 };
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
const cookieName = (slug) => `ff_vid_${slug}`;
const MAX_PATH_LEN = 1024;
const MAX_REFERER_LEN = 1024;
const MAX_UA_LEN = 512;
function sanitiseStr(s, max) {
    if (typeof s !== 'string')
        return '';
    // Strip control characters (CR/LF would corrupt JSONL).
    return s.replace(/[\x00-\x1f\x7f]/g, '').slice(0, max);
}
async function visitsRoutes(app) {
    app.post('/sites/:slug/_visit', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const ip = req.ip ?? 'unknown';
        if (!rateOk(`${slug}|${ip}`)) {
            reply.code(429);
            return { error: 'rate_limited' };
        }
        const body = (req.body || {});
        const visitPath = sanitiseStr(body.path, MAX_PATH_LEN) || '/';
        const refererRaw = sanitiseStr(body.referer, MAX_REFERER_LEN);
        const referer = refererRaw === '' ? null : refererRaw;
        const lsVid = sanitiseStr(body.lsVid, 64);
        // Resolve visitor_id with three-stage fallback:
        //   1. cookie (server set on previous visit, browser presents on
        //      every request within scope)
        //   2. lsVid passed in body (renderer's injected JS reads
        //      localStorage and includes it — survives a cleared cookie)
        //   3. mint new
        const cookieHeader = req.headers['cookie'] ?? '';
        const cookieMatch = new RegExp(`(?:^|;\\s*)${cookieName(slug)}=([^;]+)`).exec(cookieHeader);
        const cookieVid = cookieMatch ? decodeURIComponent(cookieMatch[1]) : '';
        let visitorId;
        let setCookie = false;
        if ((0, visits_1.isValidVisitorId)(cookieVid)) {
            visitorId = cookieVid;
        }
        else if ((0, visits_1.isValidVisitorId)(lsVid)) {
            // Reanchor: browser had an LS id, cookie is gone — write the cookie back.
            visitorId = lsVid;
            setCookie = true;
        }
        else {
            visitorId = (0, visits_1.newVisitorId)();
            setCookie = true;
        }
        const ua = sanitiseStr(req.headers['user-agent'], MAX_UA_LEN);
        const line = {
            ts: new Date().toISOString(),
            slug,
            visitor_id: visitorId,
            ip_ua_hash: (0, visits_1.ipUaHash)(ip, ua),
            path: visitPath,
            referer,
            ua,
        };
        // Append outside the response cycle — we don't need the disk write to
        // block a 200. Errors are swallowed (we don't want analytics to fail
        // a page load). v0.0.111 logs them to stderr only.
        (0, visits_1.appendVisit)(line).catch((e) => {
            process.stderr.write(`visits append failed: ${e.message}\n`);
        });
        if (setCookie) {
            // 1 year. HttpOnly=false so the renderer's injected JS can mirror to
            // localStorage on first response. Path=/ for site-wide reach.
            // SameSite=Lax keeps the cookie on top-level nav while declining
            // cross-site posts.
            reply.header('set-cookie', `${cookieName(slug)}=${visitorId}; Path=/; Max-Age=31536000; SameSite=Lax`);
        }
        return { visitor_id: visitorId };
    });
    app.get('/sites/:slug/_visits', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const limitRaw = Number(req.query?.limit ?? 200);
        const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 5_000)) : 200;
        const beforeTs = (req.query?.beforeTs ?? '').toString() || undefined;
        const visits = await (0, visits_1.readRecentVisits)({ slug, limit, beforeTs });
        return { visits };
    });
}
//# sourceMappingURL=visits.js.map
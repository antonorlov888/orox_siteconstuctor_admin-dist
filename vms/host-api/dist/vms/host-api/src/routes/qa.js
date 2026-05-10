"use strict";
// v0.0.79 — Q&A inbox HTTP routes.
//
//   POST /sites/:slug/qa             public — visitor submits a question.
//                                    Rate-limit: 5 / min / IP via the
//                                    existing fastify-style in-memory map.
//   GET  /sites/:slug/qa             public — non-hidden threads, with
//                                    asker_label scrubbed per block setting.
//   POST /sites/:slug/qa/:qid/answer admin (bearer) — GP posts a reply.
//   POST /sites/:slug/qa/:qid/status admin (bearer) — hide/close a thread.
//
// SMTP notification on new question: handled by the admin side. Host
// remains data-sovereign — never makes outbound mail.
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
exports.qaRoutes = qaRoutes;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const config_1 = require("../config");
const qa_1 = require("../lib/qa");
const audit_1 = require("../lib/audit");
const watermark_1 = require("../lib/watermark");
// 5 questions per minute per masked IP — generous enough that real LPs
// never hit it, tight enough that a bot can't flood the file.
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
function readQABlock(slug) {
    const cfg = (0, config_1.loadConfig)();
    const configJson = path.join(cfg.sitesDir, slug, 'config.json');
    try {
        const data = JSON.parse(fs.readFileSync(configJson, 'utf8'));
        for (const b of data.blocks ?? []) {
            if (b.type !== 'qa')
                continue;
            const visibility = b.visibility === 'gated' ? 'gated' : 'public';
            const mode = b.mode === 'public_thread' ? 'public_thread' : 'request_form';
            return { visibility, mode, anonymous: b.anonymous_to_other_investors === true };
        }
    }
    catch {
        /* fall through */
    }
    return null;
}
async function qaRoutes(app) {
    app.post('/sites/:slug/qa', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const block = readQABlock(slug);
        if (!block) {
            reply.code(404);
            return { error: 'qa_disabled' };
        }
        // 'gated' visibility is a v0.0.80 feature; until then it falls back to
        // 'public'. The block author opted into "want gated", so behaviour
        // becomes "more restrictive than public" once login lands. Until then
        // the only reasonable choice is to accept the question — losing it
        // would surprise the operator.
        const ipMasked = (0, watermark_1.maskIp)(req.ip);
        if (!rateOk(ipMasked)) {
            reply.code(429);
            return { error: 'rate_limited' };
        }
        const body = (req.body || {});
        try {
            const ev = await (0, qa_1.submitQuestion)({
                slug,
                askerEmail: (body.asker_email || '').toString(),
                body: (body.body || '').toString(),
                ipMasked,
            });
            (0, audit_1.audit)({
                ts: new Date().toISOString(),
                route: 'POST /sites/:slug/qa',
                slug,
                actor_ip: req.ip || 'unknown',
                status: 200,
                note: `qa_question id=${ev.id}`,
            });
            reply.code(201);
            return { id: ev.id, ts: ev.ts };
        }
        catch (e) {
            const msg = e.message;
            reply.code(400);
            return { error: msg };
        }
    });
    app.get('/sites/:slug/qa', async (req, reply) => {
        const { slug } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        const block = readQABlock(slug);
        if (!block) {
            reply.code(404);
            return { error: 'qa_disabled' };
        }
        const all = await (0, qa_1.listThreads)(slug);
        // Bearer-authenticated callers get the raw view (incl. hidden); public
        // callers get the scrubbed view. The auth plugin decides whether the
        // bearer is valid; here we just check the header presence.
        const authed = typeof req.headers['authorization'] === 'string'
            && req.headers['authorization'].startsWith('Bearer ');
        if (authed) {
            return { threads: all };
        }
        // iter-3 B8: in 'request_form' mode the public list is empty. Other
        // visitors must never see another investor's question. The admin
        // Inbox panel still fetches the full list via bearer auth above.
        reply.header('Cache-Control', 'public, max-age=30');
        if (block.mode === 'request_form') {
            return { threads: [] };
        }
        return { threads: (0, qa_1.toPublicView)(all, { anonymous: block.anonymous }) };
    });
    app.post('/sites/:slug/qa/:qid/answer', async (req, reply) => {
        const { slug, qid } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        if (!config_1.ID_RE.test(qid)) {
            reply.code(400);
            return { error: 'invalid_qid' };
        }
        const body = (req.body || {});
        try {
            const ev = await (0, qa_1.postAnswer)({
                slug,
                questionId: qid,
                body: (body.body || '').toString(),
                authorEmail: body.author_email,
            });
            return { id: ev.id, ts: ev.ts };
        }
        catch (e) {
            reply.code(400);
            return { error: e.message };
        }
    });
    app.post('/sites/:slug/qa/:qid/status', async (req, reply) => {
        const { slug, qid } = req.params;
        if (!config_1.SLUG_RE.test(slug)) {
            reply.code(400);
            return { error: 'invalid_slug' };
        }
        if (!config_1.ID_RE.test(qid)) {
            reply.code(400);
            return { error: 'invalid_qid' };
        }
        const body = (req.body || {});
        const status = body.status;
        try {
            const ev = await (0, qa_1.setStatus)(slug, qid, status);
            return { id: ev.id, ts: ev.ts };
        }
        catch (e) {
            reply.code(400);
            return { error: e.message };
        }
    });
}
//# sourceMappingURL=qa.js.map
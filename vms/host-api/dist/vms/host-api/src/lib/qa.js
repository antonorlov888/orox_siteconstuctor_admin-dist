"use strict";
// v0.0.79 — per-deal Q&A storage.
//
// File layout:
//   /var/sites/<slug>/qa/threads.jsonl       append-only event log
//
// Each line is a JSON object with one of three event shapes:
//   - { type: 'question', id, ts, slug, asker_email, body }
//   - { type: 'answer',   id, ts, slug, question_id, body }
//   - { type: 'status',   id, ts, slug, question_id, status }
//
// Why append-only: same reasoning as the audit log — tampering one entry
// breaks the chain of "what was visible when". The host-api never edits
// or rewrites lines; admin queries reduce the log into the current state.
//
// Status workflow:
//   * Question is created with implicit status='open'.
//   * Operator hides a question via type='status' status='hidden'.
//   * Operator answers via type='answer'; the question's effective state
//     becomes 'answered' (no separate event needed).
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
exports.submitQuestion = submitQuestion;
exports.postAnswer = postAnswer;
exports.setStatus = setStatus;
exports.listThreads = listThreads;
exports.toPublicView = toPublicView;
const fs = __importStar(require("node:fs"));
const fsp = __importStar(require("node:fs/promises"));
const path = __importStar(require("node:path"));
const crypto = __importStar(require("node:crypto"));
const config_1 = require("../config");
const MAX_BODY_LEN = 4000;
const MAX_EMAIL_LEN = 254;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
function qaFile(slug) {
    const cfg = (0, config_1.loadConfig)();
    return path.join(cfg.sitesDir, slug, 'qa', 'threads.jsonl');
}
function newId() {
    return crypto.randomBytes(9).toString('base64url');
}
async function submitQuestion(input) {
    if (!SLUG_RE.test(input.slug))
        throw new Error('invalid_slug');
    const email = (input.askerEmail || '').trim();
    const body = (input.body || '').trim();
    if (!email || email.length > MAX_EMAIL_LEN || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('invalid_email');
    }
    if (!body || body.length > MAX_BODY_LEN)
        throw new Error('invalid_body');
    const file = qaFile(input.slug);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const ev = {
        type: 'question',
        id: newId(),
        ts: new Date().toISOString(),
        slug: input.slug,
        asker_email: email,
        body,
        asker_ip_masked: input.ipMasked,
    };
    await fsp.appendFile(file, JSON.stringify(ev) + '\n', { mode: 0o640 });
    return ev;
}
async function postAnswer(input) {
    if (!SLUG_RE.test(input.slug))
        throw new Error('invalid_slug');
    if (!ID_RE.test(input.questionId))
        throw new Error('invalid_question_id');
    const body = (input.body || '').trim();
    if (!body || body.length > MAX_BODY_LEN)
        throw new Error('invalid_body');
    const ev = {
        type: 'answer',
        id: newId(),
        ts: new Date().toISOString(),
        slug: input.slug,
        question_id: input.questionId,
        body,
        author_email: input.authorEmail,
    };
    const file = qaFile(input.slug);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.appendFile(file, JSON.stringify(ev) + '\n', { mode: 0o640 });
    return ev;
}
async function setStatus(slug, questionId, status) {
    if (!SLUG_RE.test(slug))
        throw new Error('invalid_slug');
    if (!ID_RE.test(questionId))
        throw new Error('invalid_question_id');
    if (status !== 'open' && status !== 'hidden' && status !== 'closed')
        throw new Error('invalid_status');
    const ev = {
        type: 'status',
        id: newId(),
        ts: new Date().toISOString(),
        slug,
        question_id: questionId,
        status,
    };
    const file = qaFile(slug);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.appendFile(file, JSON.stringify(ev) + '\n', { mode: 0o640 });
    return ev;
}
/** Reduce the jsonl into a list of threads. Hidden threads are returned for
 *  admin callers; the public-facing route filters them out. */
async function listThreads(slug) {
    if (!SLUG_RE.test(slug))
        throw new Error('invalid_slug');
    const file = qaFile(slug);
    if (!fs.existsSync(file))
        return [];
    const raw = await fsp.readFile(file, 'utf8');
    const map = new Map();
    for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        let ev;
        try {
            ev = JSON.parse(trimmed);
        }
        catch {
            continue;
        }
        if (ev.type === 'question') {
            map.set(ev.id, { question: ev, answers: [], status: 'open' });
        }
        else if (ev.type === 'answer') {
            const t = map.get(ev.question_id);
            if (t) {
                t.answers.push(ev);
                if (t.status === 'open')
                    t.status = 'answered';
            }
        }
        else if (ev.type === 'status') {
            const t = map.get(ev.question_id);
            if (t)
                t.status = ev.status === 'open' && t.answers.length > 0 ? 'answered' : ev.status;
        }
    }
    // newest first
    const out = Array.from(map.values());
    out.sort((a, b) => b.question.ts.localeCompare(a.question.ts));
    return out;
}
function toPublicView(threads, opts) {
    const out = [];
    for (const t of threads) {
        if (t.status === 'hidden')
            continue;
        const q = t.question;
        out.push({
            question_id: q.id,
            ts: q.ts,
            asker_label: opts.anonymous ? 'Anonymous' : q.asker_email,
            body: q.body,
            // 'hidden' is filtered out above; the type-narrowed union is
            // 'open' | 'answered' | 'closed' here.
            status: t.status,
            answers: t.answers.map((a) => ({
                ts: a.ts,
                body: a.body,
                author_label: a.author_email || opts.gpEmail || 'GP',
            })),
        });
    }
    return out;
}
//# sourceMappingURL=qa.js.map
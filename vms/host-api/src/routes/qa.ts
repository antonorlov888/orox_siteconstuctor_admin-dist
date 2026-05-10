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

import type { FastifyInstance } from 'fastify';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ID_RE, SLUG_RE, loadConfig } from '../config';
import {
  submitQuestion,
  postAnswer,
  setStatus,
  listThreads,
  toPublicView,
} from '../lib/qa';
import { audit } from '../lib/audit';
import { maskIp } from '../lib/watermark';

interface QAParams { slug: string }
interface QAQidParams { slug: string; qid: string }

// 5 questions per minute per masked IP — generous enough that real LPs
// never hit it, tight enough that a bot can't flood the file.
const RATE = { windowMs: 60_000, max: 5 };
const buckets = new Map<string, { count: number; resetAt: number }>();
function rateOk(key: string): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + RATE.windowMs });
    return true;
  }
  if (b.count >= RATE.max) return false;
  b.count++;
  return true;
}

interface SiteConfigJson {
  blocks?: Array<{
    type?: string;
    visibility?: string;
    mode?: string;
    anonymous_to_other_investors?: boolean;
  }>;
}

interface QABlockState {
  visibility: 'public' | 'gated';
  // iter-3 B8: 'request_form' (default) hides the public threads list
  // entirely. Only the GP sees questions in the admin Inbox panel.
  // 'public_thread' restores the legacy v0.0.79 forum behaviour.
  mode: 'request_form' | 'public_thread';
  anonymous: boolean;
}

function readQABlock(slug: string): QABlockState | null {
  const cfg = loadConfig();
  const configJson = path.join(cfg.sitesDir, slug, 'config.json');
  try {
    const data = JSON.parse(fs.readFileSync(configJson, 'utf8')) as SiteConfigJson;
    for (const b of data.blocks ?? []) {
      if (b.type !== 'qa') continue;
      const visibility = b.visibility === 'gated' ? 'gated' : 'public';
      const mode = b.mode === 'public_thread' ? 'public_thread' : 'request_form';
      return { visibility, mode, anonymous: b.anonymous_to_other_investors === true };
    }
  } catch {
    /* fall through */
  }
  return null;
}

export async function qaRoutes(app: FastifyInstance) {
  app.post<{ Params: QAParams; Body: { asker_email?: string; body?: string } }>(
    '/sites/:slug/qa',
    async (req, reply) => {
      const { slug } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      const block = readQABlock(slug);
      if (!block) { reply.code(404); return { error: 'qa_disabled' }; }
      // 'gated' visibility is a v0.0.80 feature; until then it falls back to
      // 'public'. The block author opted into "want gated", so behaviour
      // becomes "more restrictive than public" once login lands. Until then
      // the only reasonable choice is to accept the question — losing it
      // would surprise the operator.
      const ipMasked = maskIp(req.ip);
      if (!rateOk(ipMasked)) { reply.code(429); return { error: 'rate_limited' }; }

      const body = (req.body || {}) as { asker_email?: string; body?: string };
      try {
        const ev = await submitQuestion({
          slug,
          askerEmail: (body.asker_email || '').toString(),
          body: (body.body || '').toString(),
          ipMasked,
        });
        audit({
          ts: new Date().toISOString(),
          route: 'POST /sites/:slug/qa',
          slug,
          actor_ip: req.ip || 'unknown',
          status: 200,
          note: `qa_question id=${ev.id}`,
        });
        reply.code(201);
        return { id: ev.id, ts: ev.ts };
      } catch (e) {
        const msg = (e as Error).message;
        reply.code(400);
        return { error: msg };
      }
    },
  );

  app.get<{ Params: QAParams }>(
    '/sites/:slug/qa',
    async (req, reply) => {
      const { slug } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      const block = readQABlock(slug);
      if (!block) { reply.code(404); return { error: 'qa_disabled' }; }

      const all = await listThreads(slug);
      // Bearer-authenticated callers get the raw view (incl. hidden); public
      // callers get the scrubbed view. The auth plugin decides whether the
      // bearer is valid; here we just check the header presence.
      const authed = typeof req.headers['authorization'] === 'string'
        && req.headers['authorization']!.startsWith('Bearer ');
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
      return { threads: toPublicView(all, { anonymous: block.anonymous }) };
    },
  );

  app.post<{ Params: QAQidParams; Body: { body?: string; author_email?: string } }>(
    '/sites/:slug/qa/:qid/answer',
    async (req, reply) => {
      const { slug, qid } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      if (!ID_RE.test(qid)) { reply.code(400); return { error: 'invalid_qid' }; }
      const body = (req.body || {}) as { body?: string; author_email?: string };
      try {
        const ev = await postAnswer({
          slug,
          questionId: qid,
          body: (body.body || '').toString(),
          authorEmail: body.author_email,
        });
        return { id: ev.id, ts: ev.ts };
      } catch (e) {
        reply.code(400); return { error: (e as Error).message };
      }
    },
  );

  app.post<{ Params: QAQidParams; Body: { status?: string } }>(
    '/sites/:slug/qa/:qid/status',
    async (req, reply) => {
      const { slug, qid } = req.params;
      if (!SLUG_RE.test(slug)) { reply.code(400); return { error: 'invalid_slug' }; }
      if (!ID_RE.test(qid)) { reply.code(400); return { error: 'invalid_qid' }; }
      const body = (req.body || {}) as { status?: string };
      const status = body.status as 'open' | 'hidden' | 'closed';
      try {
        const ev = await setStatus(slug, qid, status);
        return { id: ev.id, ts: ev.ts };
      } catch (e) {
        reply.code(400); return { error: (e as Error).message };
      }
    },
  );
}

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

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { loadConfig } from '../config';

export interface QuestionEvent {
  type: 'question';
  id: string;
  ts: string;
  slug: string;
  asker_email: string;
  body: string;
  /** v0.0.79 — set to the masked IP at submit time. Hidden from public view. */
  asker_ip_masked?: string;
}

export interface AnswerEvent {
  type: 'answer';
  id: string;
  ts: string;
  slug: string;
  question_id: string;
  body: string;
  /** Author of the answer — typically the GP's email. */
  author_email?: string;
}

export interface StatusEvent {
  type: 'status';
  id: string;
  ts: string;
  slug: string;
  question_id: string;
  status: 'open' | 'hidden' | 'closed';
}

export type QAEvent = QuestionEvent | AnswerEvent | StatusEvent;

export interface ThreadView {
  question: QuestionEvent;
  answers: AnswerEvent[];
  status: 'open' | 'answered' | 'hidden' | 'closed';
}

const MAX_BODY_LEN = 4000;
const MAX_EMAIL_LEN = 254;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

function qaFile(slug: string): string {
  const cfg = loadConfig();
  return path.join(cfg.sitesDir, slug, 'qa', 'threads.jsonl');
}

function newId(): string {
  return crypto.randomBytes(9).toString('base64url');
}

export interface SubmitInput {
  slug: string;
  askerEmail: string;
  body: string;
  ipMasked?: string;
}

export async function submitQuestion(input: SubmitInput): Promise<QuestionEvent> {
  if (!SLUG_RE.test(input.slug)) throw new Error('invalid_slug');
  const email = (input.askerEmail || '').trim();
  const body = (input.body || '').trim();
  if (!email || email.length > MAX_EMAIL_LEN || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('invalid_email');
  }
  if (!body || body.length > MAX_BODY_LEN) throw new Error('invalid_body');

  const file = qaFile(input.slug);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const ev: QuestionEvent = {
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

export interface AnswerInput {
  slug: string;
  questionId: string;
  body: string;
  authorEmail?: string;
}

export async function postAnswer(input: AnswerInput): Promise<AnswerEvent> {
  if (!SLUG_RE.test(input.slug)) throw new Error('invalid_slug');
  if (!ID_RE.test(input.questionId)) throw new Error('invalid_question_id');
  const body = (input.body || '').trim();
  if (!body || body.length > MAX_BODY_LEN) throw new Error('invalid_body');

  const ev: AnswerEvent = {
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

export async function setStatus(slug: string, questionId: string, status: StatusEvent['status']): Promise<StatusEvent> {
  if (!SLUG_RE.test(slug)) throw new Error('invalid_slug');
  if (!ID_RE.test(questionId)) throw new Error('invalid_question_id');
  if (status !== 'open' && status !== 'hidden' && status !== 'closed') throw new Error('invalid_status');

  const ev: StatusEvent = {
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
export async function listThreads(slug: string): Promise<ThreadView[]> {
  if (!SLUG_RE.test(slug)) throw new Error('invalid_slug');
  const file = qaFile(slug);
  if (!fs.existsSync(file)) return [];

  const raw = await fsp.readFile(file, 'utf8');
  const map = new Map<string, ThreadView>();
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let ev: QAEvent;
    try { ev = JSON.parse(trimmed) as QAEvent; } catch { continue; }
    if (ev.type === 'question') {
      map.set(ev.id, { question: ev, answers: [], status: 'open' });
    } else if (ev.type === 'answer') {
      const t = map.get(ev.question_id);
      if (t) {
        t.answers.push(ev);
        if (t.status === 'open') t.status = 'answered';
      }
    } else if (ev.type === 'status') {
      const t = map.get(ev.question_id);
      if (t) t.status = ev.status === 'open' && t.answers.length > 0 ? 'answered' : ev.status;
    }
  }
  // newest first
  const out = Array.from(map.values());
  out.sort((a, b) => b.question.ts.localeCompare(a.question.ts));
  return out;
}

/** Public view: hide the asker's email when the block has anonymous mode on,
 *  drop hidden threads, and never expose IPs.
 *  Returns a serialisable shape ready for the renderer. */
export interface PublicThreadView {
  question_id: string;
  ts: string;
  asker_label: string;
  body: string;
  answers: Array<{ ts: string; body: string; author_label: string }>;
  status: 'open' | 'answered' | 'closed';
}
export function toPublicView(threads: ThreadView[], opts: { anonymous: boolean; gpEmail?: string }): PublicThreadView[] {
  const out: PublicThreadView[] = [];
  for (const t of threads) {
    if (t.status === 'hidden') continue;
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

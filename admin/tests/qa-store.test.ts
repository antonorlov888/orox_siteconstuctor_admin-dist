/**
 * v0.0.79 — Q&A append-only store contract.
 *
 *   1. submitQuestion validates email and body length, persists a
 *      question event, returns the synthesized id+ts.
 *   2. postAnswer + setStatus append correctly-shaped events.
 *   3. listThreads reduces the jsonl into the current state, with
 *      `status` = 'answered' once an answer arrives, 'hidden' on
 *      explicit hide, and ignores hidden in the public view.
 *   4. toPublicView scrubs the asker email when anonymous=true and
 *      drops hidden threads.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

let scratch: string;
let qaMod: typeof import('../../vms/host-api/src/lib/qa');

beforeEach(async () => {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-qa-'));
  process.env.FF_SITES_DIR = path.join(scratch, 'sites');
  process.env.FF_WWW_DIR = path.join(scratch, 'www');
  process.env.FF_NGINX_SITES = path.join(scratch, 'nginx');
  process.env.FF_BEARER_FILE = path.join(scratch, 'bearer');
  process.env.FF_AUDIT_FILE = path.join(scratch, 'audit.jsonl');
  process.env.FF_REPO_DIR = '/opt/ff-host';
  process.env.FF_NGINX_TEMPLATE = path.join(scratch, 'template');
  process.env.ADMIN_EMAIL = 'admin@example.com';
  process.env.API_TOKEN = 'test-bearer';
  process.env.FF_TOKEN_SECRET = 'a'.repeat(64);
  process.env.FF_ALLOW_DEV_TOKEN_SECRET = '1';
  vi.resetModules();
  qaMod = await import('../../vms/host-api/src/lib/qa');
  await fsp.mkdir(path.join(scratch, 'sites', 'demo'), { recursive: true });
});

afterEach(async () => {
  await fsp.rm(scratch, { recursive: true, force: true });
});

describe('Q&A — submit / answer / status', () => {
  it('rejects malformed email', async () => {
    await expect(qaMod.submitQuestion({ slug: 'demo', askerEmail: 'not-an-email', body: 'x' })).rejects.toThrow(/invalid_email/);
    await expect(qaMod.submitQuestion({ slug: 'demo', askerEmail: '', body: 'x' })).rejects.toThrow(/invalid_email/);
  });

  it('rejects empty body', async () => {
    await expect(qaMod.submitQuestion({ slug: 'demo', askerEmail: 'a@b.example', body: '' })).rejects.toThrow(/invalid_body/);
  });

  it('persists a well-formed question and returns id+ts', async () => {
    const ev = await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'lp@fund.example', body: 'How is performance YTD?' });
    expect(ev.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(typeof ev.ts).toBe('string');
    expect(new Date(ev.ts).getTime()).toBeGreaterThan(0);
  });

  it('answer flips status from open to answered', async () => {
    const q = await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'lp@fund.example', body: 'Q1' });
    await qaMod.postAnswer({ slug: 'demo', questionId: q.id, body: 'A1', authorEmail: 'gp@fund.example' });
    const list = await qaMod.listThreads('demo');
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('answered');
    expect(list[0].answers).toHaveLength(1);
  });

  it('setStatus hidden takes the thread out of the public view', async () => {
    const q = await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'lp@fund.example', body: 'Q1' });
    await qaMod.setStatus('demo', q.id, 'hidden');
    const all = await qaMod.listThreads('demo');
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe('hidden');
    const pub = qaMod.toPublicView(all, { anonymous: false });
    expect(pub).toEqual([]);
  });
});

describe('Q&A — public view scrubbing', () => {
  it('replaces asker_email with Anonymous when block.anonymous=true', async () => {
    const q = await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'lp@fund.example', body: 'Q1' });
    await qaMod.postAnswer({ slug: 'demo', questionId: q.id, body: 'A1' });
    const all = await qaMod.listThreads('demo');
    const pub = qaMod.toPublicView(all, { anonymous: true });
    expect(pub[0].asker_label).toBe('Anonymous');
    expect(pub[0].body).toBe('Q1');
  });

  it('exposes asker_email when block.anonymous=false', async () => {
    const q = await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'lp@fund.example', body: 'Q1' });
    const all = await qaMod.listThreads('demo');
    const pub = qaMod.toPublicView(all, { anonymous: false });
    expect(pub[0].asker_label).toBe('lp@fund.example');
  });

  it('ordering is newest first', async () => {
    const a = await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'a@x.example', body: 'first' });
    await new Promise((r) => setTimeout(r, 5));
    const b = await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'b@x.example', body: 'second' });
    const list = await qaMod.listThreads('demo');
    expect(list[0].question.id).toBe(b.id);
    expect(list[1].question.id).toBe(a.id);
  });

  it('IP is not exposed in public view', async () => {
    await qaMod.submitQuestion({ slug: 'demo', askerEmail: 'lp@fund.example', body: 'Q1', ipMasked: '10.0.0.x' });
    const all = await qaMod.listThreads('demo');
    const pub = qaMod.toPublicView(all, { anonymous: false });
    const json = JSON.stringify(pub);
    expect(json).not.toContain('10.0.0.x');
  });
});

/**
 * v0.0.78 — activity log aggregation contract.
 *
 *  Pins:
 *    1. aggregateActivity() filters by slug + optional document_id + since.
 *    2. Sums dwell_ms per (doc, viewer, page).
 *    3. Counts distinct sessions via session_id.
 *    4. Returns deterministic ordering (by total_sessions desc, then last_seen desc).
 *    5. activityToCsv() emits an exhaustive header row + one line per (doc, viewer).
 *    6. Garbage / off-topic lines in the audit file are silently skipped.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

let scratch: string;
let auditFile: string;

beforeEach(async () => {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-activity-'));
  auditFile = path.join(scratch, 'audit.jsonl');
  process.env.FF_SITES_DIR = path.join(scratch, 'sites');
  process.env.FF_WWW_DIR = path.join(scratch, 'www');
  process.env.FF_NGINX_SITES = path.join(scratch, 'nginx');
  process.env.FF_BEARER_FILE = path.join(scratch, 'bearer');
  process.env.FF_AUDIT_FILE = auditFile;
  process.env.FF_REPO_DIR = '/opt/ff-host';
  process.env.FF_NGINX_TEMPLATE = path.join(scratch, 'template');
  process.env.ADMIN_EMAIL = 'admin@example.com';
  process.env.API_TOKEN = 'test-bearer';
  process.env.FF_TOKEN_SECRET = 'a'.repeat(64);
  process.env.FF_ALLOW_DEV_TOKEN_SECRET = '1';
  await fsp.mkdir(path.dirname(auditFile), { recursive: true });
});

afterEach(async () => {
  await fsp.rm(scratch, { recursive: true, force: true });
});

async function writeAuditLines(lines: any[]): Promise<void> {
  await fsp.writeFile(auditFile, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

async function freshActivity() {
  vi.resetModules();
  return import('../../vms/host-api/src/lib/activity');
}

describe('aggregateActivity — happy path', () => {
  it('groups by document_id then viewer_email, summing dwell_ms', async () => {
    await writeAuditLines([
      { ts: '2026-05-09T10:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_view_started', document_id: 'docA', session_id: 's1', viewer_email: 'lp1@fund.example' },
      { ts: '2026-05-09T10:00:30Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp1@fund.example', page: 1, dwell_ms: 30000 },
      { ts: '2026-05-09T10:01:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp1@fund.example', page: 2, dwell_ms: 45000 },
      { ts: '2026-05-09T10:02:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_view_finished', document_id: 'docA', session_id: 's1', viewer_email: 'lp1@fund.example' },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out).toHaveLength(1);
    expect(out[0].document_id).toBe('docA');
    expect(out[0].viewers).toHaveLength(1);
    expect(out[0].viewers[0].viewer_email).toBe('lp1@fund.example');
    expect(out[0].viewers[0].total_dwell_ms).toBe(75000);
    expect(out[0].viewers[0].per_page_dwell_ms[1]).toBe(30000);
    expect(out[0].viewers[0].per_page_dwell_ms[2]).toBe(45000);
    expect(out[0].viewers[0].sessions).toBe(1);
  });

  it('counts distinct sessions per viewer', async () => {
    await writeAuditLines([
      { ts: '2026-05-09T10:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_view_started', document_id: 'docA', session_id: 's1', viewer_email: 'lp@fund.example' },
      { ts: '2026-05-09T11:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_view_started', document_id: 'docA', session_id: 's2', viewer_email: 'lp@fund.example' },
      { ts: '2026-05-09T11:00:30Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's2', viewer_email: 'lp@fund.example', page: 1, dwell_ms: 5000 },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out[0].viewers[0].sessions).toBe(2);
  });

  it('separates viewers with different emails', async () => {
    await writeAuditLines([
      { ts: '2026-05-09T10:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'a@fund.example', page: 1, dwell_ms: 10000 },
      { ts: '2026-05-09T10:00:30Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's2', viewer_email: 'b@fund.example', page: 1, dwell_ms: 20000 },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out[0].unique_viewers).toBe(2);
    const emails = out[0].viewers.map((v) => v.viewer_email).sort();
    expect(emails).toEqual(['a@fund.example', 'b@fund.example']);
  });
});

describe('aggregateActivity — filtering', () => {
  it('document_id filter narrows to one doc', async () => {
    await writeAuditLines([
      { ts: '2026-05-09T10:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp@x', page: 1, dwell_ms: 1000 },
      { ts: '2026-05-09T10:00:01Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docB', session_id: 's2', viewer_email: 'lp@x', page: 1, dwell_ms: 2000 },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo', documentId: 'docA' });
    expect(out).toHaveLength(1);
    expect(out[0].document_id).toBe('docA');
  });

  it('since filter excludes older events', async () => {
    await writeAuditLines([
      { ts: '2026-05-08T00:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp@x', page: 1, dwell_ms: 1000 },
      { ts: '2026-05-09T00:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's2', viewer_email: 'lp@x', page: 1, dwell_ms: 2000 },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo', since: '2026-05-08T12:00:00Z' });
    expect(out[0].viewers[0].total_dwell_ms).toBe(2000);
  });

  it('foreign slugs are excluded', async () => {
    await writeAuditLines([
      { ts: '2026-05-09T10:00:00Z', route: 'POST /event', slug: 'other', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp@x', page: 1, dwell_ms: 5000 },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out).toEqual([]);
  });
});

describe('aggregateActivity — robustness', () => {
  it('skips lines without event_type (regular audit lines)', async () => {
    await writeAuditLines([
      { ts: '2026-05-09T10:00:00Z', route: 'PUT /sites/:slug', slug: 'demo', actor_ip: '1.1.1.1', status: 200 },
      { ts: '2026-05-09T10:00:01Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp@x', page: 1, dwell_ms: 1000 },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out).toHaveLength(1);
    expect(out[0].viewers[0].total_dwell_ms).toBe(1000);
  });

  it('clamps absurd dwell values (> 1h)', async () => {
    await writeAuditLines([
      { ts: '2026-05-09T10:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200, event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp@x', page: 1, dwell_ms: 24 * 60 * 60 * 1000 },
    ]);
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out[0].viewers[0].total_dwell_ms).toBeLessThanOrEqual(60 * 60 * 1000);
  });

  it('returns empty array when audit file is absent', async () => {
    fs.rmSync(auditFile, { force: true });
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out).toEqual([]);
  });

  it('skips unparseable JSON lines without throwing', async () => {
    await fsp.writeFile(auditFile, 'not-json\n' + JSON.stringify({
      ts: '2026-05-09T10:00:00Z', route: 'POST /event', slug: 'demo', actor_ip: '1.1.1.1', status: 200,
      event_type: 'pdf_page_dwell', document_id: 'docA', session_id: 's1', viewer_email: 'lp@x', page: 1, dwell_ms: 5000,
    }) + '\n');
    const { aggregateActivity } = await freshActivity();
    const out = await aggregateActivity({ slug: 'demo' });
    expect(out[0].viewers[0].total_dwell_ms).toBe(5000);
  });
});

describe('activityToCsv', () => {
  it('emits a header + one row per (doc, viewer)', async () => {
    const { activityToCsv } = await freshActivity();
    const csv = activityToCsv([
      {
        document_id: 'docA',
        total_sessions: 2,
        unique_viewers: 1,
        viewers: [
          {
            viewer_email: 'lp@fund.example',
            sessions: 2,
            total_dwell_ms: 75000,
            first_seen: '2026-05-09T10:00:00Z',
            last_seen: '2026-05-09T11:00:00Z',
            per_page_dwell_ms: { 1: 30000, 2: 45000 },
            last_ip_masked: '91.234.56.x',
          },
        ],
      },
    ]);
    // v0.0.97 B17 — `last_ip` (unmasked, operator-only) sits ahead of the
    // back-compat `last_ip_masked` column in the CSV header.
    expect(csv.split('\n')[0]).toBe('document_id,viewer_email,sessions,total_dwell_ms,first_seen,last_seen,last_ip,last_ip_masked');
    expect(csv).toContain('docA,lp@fund.example,2,75000');
    expect(csv).toContain('91.234.56.x');
  });

  it('quotes fields containing commas or quotes', async () => {
    const { activityToCsv } = await freshActivity();
    const csv = activityToCsv([
      {
        document_id: 'doc,with,commas',
        total_sessions: 1,
        unique_viewers: 1,
        viewers: [{
          viewer_email: 'a"b@x.example',
          sessions: 1, total_dwell_ms: 0,
          first_seen: 'x', last_seen: 'y',
          per_page_dwell_ms: {},
        }],
      },
    ]);
    expect(csv).toContain('"doc,with,commas"');
    expect(csv).toContain('"a""b@x.example"');
  });
});

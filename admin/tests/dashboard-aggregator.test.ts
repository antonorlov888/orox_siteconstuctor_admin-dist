/**
 * v0.0.84 — site dashboard aggregator contract.
 *
 *   1. Filters by slug.
 *   2. Counts unique actor_ips into 1d / 7d / 30d buckets.
 *   3. Tops top-5 routes by count.
 *   4. Buckets statuses into 2xx/3xx/4xx/5xx.
 *   5. Picks `last_deploy_ts` from the most recent successful PUT
 *      /sites/:slug audit line.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

let scratch: string;
let auditFile: string;
let dashMod: typeof import('../../vms/host-api/src/lib/dashboard');

beforeEach(async () => {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-dash-'));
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
  vi.resetModules();
  dashMod = await import('../../vms/host-api/src/lib/dashboard');
});

afterEach(async () => {
  await fsp.rm(scratch, { recursive: true, force: true });
});

async function writeAudit(lines: any[]): Promise<void> {
  await fsp.writeFile(auditFile, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

const isoNow = () => new Date().toISOString();
const isoMinusHours = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const isoMinusDays = (d: number) => new Date(Date.now() - d * 24 * 3600 * 1000).toISOString();

describe('aggregateDashboard', () => {
  it('returns zeros when audit file is empty', async () => {
    const r = await dashMod.aggregateDashboard('demo');
    expect(r.unique_actors_30d).toBe(0);
    expect(r.top_routes).toEqual([]);
    expect(r.events_scanned).toBe(0);
  });

  it('returns zeros when audit file is missing entirely', async () => {
    fs.rmSync(auditFile, { force: true });
    const r = await dashMod.aggregateDashboard('demo');
    expect(r.unique_actors_30d).toBe(0);
  });

  it('counts unique actors per bucket (today / 7d / 30d)', async () => {
    await writeAudit([
      { ts: isoNow(), route: 'GET /healthz', slug: 'demo', actor_ip: '1.1.1.1', status: 200 },
      { ts: isoMinusHours(2), route: 'GET /healthz', slug: 'demo', actor_ip: '1.1.1.2', status: 200 },
      { ts: isoMinusDays(3), route: 'GET /healthz', slug: 'demo', actor_ip: '1.1.1.3', status: 200 },
      { ts: isoMinusDays(20), route: 'GET /healthz', slug: 'demo', actor_ip: '1.1.1.4', status: 200 },
      { ts: isoMinusDays(60), route: 'GET /healthz', slug: 'demo', actor_ip: '1.1.1.5', status: 200 },
    ]);
    const r = await dashMod.aggregateDashboard('demo');
    expect(r.unique_actors_today).toBe(2);
    expect(r.unique_actors_7d).toBe(3);
    expect(r.unique_actors_30d).toBe(4);  // 60d entry excluded
  });

  it('ignores lines for foreign slugs', async () => {
    await writeAudit([
      { ts: isoNow(), route: 'GET /healthz', slug: 'other', actor_ip: '1.1.1.1', status: 200 },
      { ts: isoNow(), route: 'GET /healthz', slug: 'demo', actor_ip: '2.2.2.2', status: 200 },
    ]);
    const r = await dashMod.aggregateDashboard('demo');
    expect(r.unique_actors_today).toBe(1);
  });

  it('picks the most recent PUT /sites/:slug 2xx as last_deploy_ts', async () => {
    const earlier = isoMinusDays(2);
    const later = isoMinusDays(1);
    await writeAudit([
      { ts: earlier, route: 'PUT /sites/:slug', slug: 'demo', actor_ip: 'admin', status: 200 },
      { ts: later, route: 'PUT /sites/:slug', slug: 'demo', actor_ip: 'admin', status: 200 },
      { ts: isoNow(), route: 'PUT /sites/:slug', slug: 'demo', actor_ip: 'admin', status: 500 },
    ]);
    const r = await dashMod.aggregateDashboard('demo');
    expect(r.last_deploy_ts).toBe(later);
  });

  it('top_routes returns at most 5 sorted by count desc', async () => {
    const events: any[] = [];
    for (let i = 0; i < 10; i++) events.push({ ts: isoNow(), route: 'GET /a', slug: 'demo', actor_ip: '1.1.1.1', status: 200 });
    for (let i = 0; i < 5; i++)  events.push({ ts: isoNow(), route: 'GET /b', slug: 'demo', actor_ip: '1.1.1.1', status: 200 });
    for (let i = 0; i < 1; i++)  events.push({ ts: isoNow(), route: 'GET /c', slug: 'demo', actor_ip: '1.1.1.1', status: 200 });
    await writeAudit(events);
    const r = await dashMod.aggregateDashboard('demo');
    expect(r.top_routes[0]).toEqual({ route: 'GET /a', count: 10 });
    expect(r.top_routes[1]).toEqual({ route: 'GET /b', count: 5 });
    expect(r.top_routes.length).toBeLessThanOrEqual(5);
  });

  it('status buckets count by 2xx/3xx/4xx/5xx', async () => {
    await writeAudit([
      { ts: isoNow(), route: 'GET /a', slug: 'demo', actor_ip: '1.1.1.1', status: 200 },
      { ts: isoNow(), route: 'GET /a', slug: 'demo', actor_ip: '1.1.1.1', status: 301 },
      { ts: isoNow(), route: 'GET /a', slug: 'demo', actor_ip: '1.1.1.1', status: 404 },
      { ts: isoNow(), route: 'GET /a', slug: 'demo', actor_ip: '1.1.1.1', status: 500 },
    ]);
    const r = await dashMod.aggregateDashboard('demo');
    expect(r.status_buckets).toEqual({ '2xx': 1, '3xx': 1, '4xx': 1, '5xx': 1 });
  });

  it('rejects malformed slug', async () => {
    await expect(dashMod.aggregateDashboard('Bad/Slug')).rejects.toThrow(/invalid_slug/);
  });
});

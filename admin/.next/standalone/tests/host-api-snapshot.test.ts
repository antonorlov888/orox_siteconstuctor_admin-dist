/**
 * v0.0.76 — host-api per-site snapshot/restore round-trip.
 *
 *   1. createSnapshot tars the slug's /var/sites/<slug>/ tree into
 *      /var/sites/_backups/<slug>/<ts>.tar.gz.
 *   2. listSnapshots reflects the new file with size + ts.
 *   3. restoreSnapshot extracts on top of a wiped (or modified) live tree
 *      and preserves the prior live state at <slug>.prev/.
 *   4. Retention prunes anything past RETENTION (default 10).
 *
 * The shell `tar` binary is required on PATH. Skipped when missing
 * (Windows-only CI without WSL).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

let scratch: string;
let sites: string;
let www: string;
let nginxSites: string;

const tarPresent = (() => {
  try {
    const r = spawnSync('tar', ['--version'], { stdio: 'ignore' });
    return r.status === 0;
  } catch {
    return false;
  }
})();

beforeEach(async () => {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-snap-'));
  sites = path.join(scratch, 'sites');
  www = path.join(scratch, 'www');
  nginxSites = path.join(scratch, 'nginx');
  await fsp.mkdir(sites, { recursive: true });
  await fsp.mkdir(www, { recursive: true });
  await fsp.mkdir(nginxSites, { recursive: true });

  process.env.FF_SITES_DIR = sites;
  process.env.FF_WWW_DIR = www;
  process.env.FF_NGINX_SITES = nginxSites;
  process.env.FF_BEARER_FILE = path.join(scratch, 'bearer');
  process.env.FF_AUDIT_FILE = path.join(scratch, 'audit.jsonl');
  process.env.FF_REPO_DIR = '/opt/ff-host';
  process.env.FF_NGINX_TEMPLATE = path.join(scratch, 'template');
  process.env.ADMIN_EMAIL = 'admin@example.com';
  process.env.API_TOKEN = 'test-bearer';
  process.env.FF_TOKEN_SECRET = 'test-token-secret';
  process.env.FF_ALLOW_DEV_TOKEN_SECRET = '1';
});

afterEach(async () => {
  await fsp.rm(scratch, { recursive: true, force: true });
});

async function freshSnapshot() {
  vi.resetModules();
  return import('../../vms/host-api/src/lib/snapshot');
}

async function writeSlug(slug: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(sites, slug, rel);
    await fsp.mkdir(path.dirname(p), { recursive: true });
    await fsp.writeFile(p, content);
  }
}

describe.skipIf(!tarPresent)('host-api snapshot — v0.0.76 backup/restore', () => {
  it('createSnapshot writes <ts>.tar.gz under _backups/<slug>/', async () => {
    const slug = 'home';
    await writeSlug(slug, {
      'config.json': '{"slug":"home","schema_version":2,"blocks":[]}',
      'assets/logo.png': 'PNG-DATA',
      'documents/p.pdf': '%PDF-1.4 fake',
    });

    const { createSnapshot, listSnapshots, RETENTION } = await freshSnapshot();
    const r = await createSnapshot(slug);
    expect(r.ts).toMatch(/^\d{8}T\d{6}Z$/);
    expect(r.size).toBeGreaterThan(0);
    expect(fs.existsSync(r.path)).toBe(true);

    const list = await listSnapshots(slug);
    expect(list).toHaveLength(1);
    expect(list[0].ts).toBe(r.ts);
    expect(RETENTION).toBe(10);
  });

  it('rejects snapshot of a non-existent slug', async () => {
    const { createSnapshot } = await freshSnapshot();
    await expect(createSnapshot('does-not-exist')).rejects.toThrow(/site_not_found/);
  });

  it('restore round-trips and preserves prior state at <slug>.prev/', async () => {
    const slug = 'demo';
    await writeSlug(slug, { 'config.json': '{"version":1}' });
    const { createSnapshot, restoreSnapshot } = await freshSnapshot();
    const snap = await createSnapshot(slug);

    // Mutate live config; then restore.
    await fsp.writeFile(path.join(sites, slug, 'config.json'), '{"version":99}');

    const r = await restoreSnapshot(slug, snap.ts);
    expect(r.preserved_prev).toBe(path.join(sites, `${slug}.prev`));
    const restored = await fsp.readFile(path.join(sites, slug, 'config.json'), 'utf8');
    expect(restored).toBe('{"version":1}');
    const prev = await fsp.readFile(path.join(sites, `${slug}.prev`, 'config.json'), 'utf8');
    expect(prev).toBe('{"version":99}');
  });

  it('rejects restore of an invalid ts', async () => {
    const { restoreSnapshot } = await freshSnapshot();
    await expect(restoreSnapshot('demo', 'not-a-ts')).rejects.toThrow(/invalid_ts/);
  });

  it('pruneSnapshots keeps newest N and drops the rest', async () => {
    const slug = 'multi';
    await writeSlug(slug, { 'config.json': '{}' });
    const { createSnapshot, listSnapshots, pruneSnapshots, RETENTION } = await freshSnapshot();

    // Take one real snapshot, then fabricate fakes with monotonic timestamps
    // so we don't have to wait 10 wall-clock seconds.
    await createSnapshot(slug);
    const dir = path.join(sites, '_backups', slug);
    for (let i = 0; i < RETENTION + 3; i += 1) {
      // YYYYMMDDTHHMMSSZ — 8 digits + T + 6 digits + Z. Walk through i so
      // each name is unique and sortable.
      const day = ((i % 9) + 1).toString();
      const hour = (i % 24).toString().padStart(2, '0');
      const ts = `2026010${day}T${hour}0000Z`;
      await fsp.writeFile(path.join(dir, `${ts}.tar.gz`), `fake-${i}`);
    }
    const before = await listSnapshots(slug);
    expect(before.length).toBeGreaterThan(RETENTION);
    const { pruned } = await pruneSnapshots(slug);
    expect(pruned.length).toBe(before.length - RETENTION);
    const after = await listSnapshots(slug);
    expect(after).toHaveLength(RETENTION);
    // Newest survivors are the largest timestamps.
    expect(after[0].ts > after[after.length - 1].ts).toBe(true);
  });
});

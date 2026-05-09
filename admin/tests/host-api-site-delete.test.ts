/**
 * v0.0.74 — site delete on host-api must:
 *   1. Remove /var/sites/<slug>/, /var/www/<slug>/, .new/, .prev/.
 *   2. Remove the per-slug nginx file at <FF_NGINX_SITES>/<slug>.ff.conf
 *      (NOT <slug>.conf — that was the bug fixed in v0.0.74).
 *   3. Return byte counts so admin can audit how much was freed.
 *
 * These tests run against scratch dirs set via env vars; nginx reload + sudo
 * paths are not exercised here (no fail if the conf simply doesn't exist —
 * removeSiteConf shells `sudo -n rm -f` and silently returns).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

let scratch: string;
let sites: string;
let www: string;
let nginxSites: string;

beforeEach(async () => {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-host-store-'));
  sites = path.join(scratch, 'sites');
  www = path.join(scratch, 'www');
  nginxSites = path.join(scratch, 'nginx');
  await fsp.mkdir(sites, { recursive: true });
  await fsp.mkdir(www, { recursive: true });
  await fsp.mkdir(nginxSites, { recursive: true });

  // host-api config.ts reads these on first loadConfig(); it caches, but each
  // test imports the module afresh via vi.resetModules.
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

async function freshStore() {
  // host-api config caches in module scope. resetModules forces a clean
  // re-import so each test sees its own scratch dirs.
  vi.resetModules();
  return import('../../vms/host-api/src/lib/store');
}

async function writeFile(p: string, bytes: number) {
  await fsp.mkdir(path.dirname(p), { recursive: true });
  await fsp.writeFile(p, Buffer.alloc(bytes, 0x42));
}

describe('host-api deleteSite — v0.0.74 fixes', () => {
  it('returns bytes_freed summing /var/sites + /var/www trees', async () => {
    const slug = 'demo-site';
    await writeFile(path.join(sites, slug, 'config.json'), 100);
    await writeFile(path.join(sites, slug, 'assets/logo.png'), 5_000);
    await writeFile(path.join(sites, slug, 'documents/p.pdf'), 50_000);
    await writeFile(path.join(www, slug, 'index.html'), 2_000);
    await writeFile(path.join(www, `${slug}.prev`, 'index.html'), 1_500);

    const { deleteSite } = await freshStore();
    const report = await deleteSite(slug);

    expect(report.bytes_freed).toBe(100 + 5_000 + 50_000 + 2_000 + 1_500);
    expect(report.removed.sites).toBe(true);
    expect(report.removed.www).toBe(true);
    expect(report.removed.www_prev).toBe(true);
    expect(fs.existsSync(path.join(sites, slug))).toBe(false);
    expect(fs.existsSync(path.join(www, slug))).toBe(false);
    expect(fs.existsSync(path.join(www, `${slug}.prev`))).toBe(false);
  });

  it('targets <slug>.ff.conf (the v0.0.74 bug fix), not <slug>.conf', async () => {
    const slug = 'leaked';
    // Pre-place a wrong-named file to prove deleteSite() does NOT touch it.
    await writeFile(path.join(nginxSites, `${slug}.conf`), 10);
    // The ff.conf will be unlinkable only via sudo on a real host, but
    // removeSiteConf swallows ENOENT-equivalent failures, so its absence
    // here doesn't break the test.
    await writeFile(path.join(sites, slug, 'config.json'), 1);
    const { deleteSite } = await freshStore();
    await deleteSite(slug);
    // The wrong-named file (operator-managed *.conf) must remain untouched.
    expect(fs.existsSync(path.join(nginxSites, `${slug}.conf`))).toBe(true);
  });

  it('reports zero bytes when nothing exists (idempotent)', async () => {
    const { deleteSite } = await freshStore();
    const report = await deleteSite('never-was-here');
    expect(report.bytes_freed).toBe(0);
    expect(report.removed.sites).toBe(false);
    expect(report.removed.www).toBe(false);
  });

  it('rejects an invalid slug (path-traversal guard)', async () => {
    const { deleteSite } = await freshStore();
    await expect(deleteSite('../../etc/passwd')).rejects.toThrow(/invalid_slug/);
  });
});

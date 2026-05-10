/**
 * v0.0.83 — compliance bundle staging contract.
 *
 *   1. buildBundle() copies config.json, investors.jsonl, qa.jsonl, the
 *      documents/ tree, and the slug-filtered audit lines into a fresh
 *      staging dir.
 *   2. Audit lines for OTHER slugs MUST NOT appear in audit.jsonl.
 *   3. manifest.txt lists every file with sha256 + size + relative path,
 *      sorted, and excludes itself.
 *   4. README.txt is present and references sha256sum / minisign.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';

let scratch: string;
let bundleMod: typeof import('../../vms/host-api/src/lib/compliance-bundle');

beforeEach(async () => {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-bundle-'));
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
  process.env.FF_SKIP_AUTOSTART = '1';
  vi.resetModules();
  bundleMod = await import('../../vms/host-api/src/lib/compliance-bundle');

  const siteDir = path.join(scratch, 'sites', 'demo');
  await fsp.mkdir(path.join(siteDir, 'documents'), { recursive: true });
  await fsp.mkdir(path.join(siteDir, 'investors'), { recursive: true });
  await fsp.mkdir(path.join(siteDir, 'qa'), { recursive: true });
  await fsp.writeFile(path.join(siteDir, 'config.json'), JSON.stringify({ slug: 'demo', schema_version: 2 }));
  await fsp.writeFile(path.join(siteDir, 'investors', 'list.jsonl'),
    JSON.stringify({ type: 'add', email: 'lp@x.example', ts: '2026-01-01T00:00:00Z' }) + '\n');
  await fsp.writeFile(path.join(siteDir, 'qa', 'threads.jsonl'),
    JSON.stringify({ type: 'question', id: 'q1', ts: '2026-02-01T00:00:00Z', slug: 'demo', asker_email: 'lp@x.example', body: 'Q?' }) + '\n');
  await fsp.writeFile(path.join(siteDir, 'documents', 'doc-1.pdf'), Buffer.from('%PDF-1.4 fake content'));
  // Audit log: 2 lines for `demo`, 1 line for a foreign slug.
  await fsp.writeFile(path.join(scratch, 'audit.jsonl'), [
    JSON.stringify({ ts: '2026-05-01T00:00:00Z', route: 'PUT /sites/:slug', slug: 'demo', actor_ip: '1.1.1.1', status: 200 }),
    JSON.stringify({ ts: '2026-05-02T00:00:00Z', route: 'PUT /sites/:slug', slug: 'demo', actor_ip: '1.1.1.1', status: 200 }),
    JSON.stringify({ ts: '2026-05-03T00:00:00Z', route: 'PUT /sites/:slug', slug: 'other', actor_ip: '1.1.1.1', status: 200 }),
  ].join('\n') + '\n');
});

afterEach(async () => {
  await fsp.rm(scratch, { recursive: true, force: true });
});

describe('buildBundle — staging dir contract', () => {
  it('copies config.json + investors + qa + documents/', async () => {
    const b = await bundleMod.buildBundle('demo');
    try {
      expect(fs.existsSync(path.join(b.stagingDir, 'config.json'))).toBe(true);
      expect(fs.existsSync(path.join(b.stagingDir, 'investors.jsonl'))).toBe(true);
      expect(fs.existsSync(path.join(b.stagingDir, 'qa.jsonl'))).toBe(true);
      expect(fs.existsSync(path.join(b.stagingDir, 'documents', 'doc-1.pdf'))).toBe(true);
    } finally {
      await b.cleanup();
    }
  });

  it('audit.jsonl excludes lines for OTHER slugs', async () => {
    const b = await bundleMod.buildBundle('demo');
    try {
      const audit = await fsp.readFile(path.join(b.stagingDir, 'audit.jsonl'), 'utf8');
      const lines = audit.split('\n').filter(Boolean);
      expect(lines).toHaveLength(2);
      for (const l of lines) {
        const obj = JSON.parse(l) as { slug: string };
        expect(obj.slug).toBe('demo');
      }
      expect(audit).not.toContain('"other"');
    } finally {
      await b.cleanup();
    }
  });

  it('manifest.txt lists every staged file with sha256 + size, excluding itself', async () => {
    const b = await bundleMod.buildBundle('demo');
    try {
      const manifest = await fsp.readFile(path.join(b.stagingDir, 'manifest.txt'), 'utf8');
      // Should NOT list manifest.txt itself.
      expect(manifest).not.toMatch(/manifest\.txt$/m);
      // Should list everything else.
      for (const rel of ['config.json', 'investors.jsonl', 'qa.jsonl', 'audit.jsonl', 'documents/doc-1.pdf', 'README.txt']) {
        expect(manifest).toContain(rel);
      }
      // Pick a random file and check sha matches.
      const configPath = path.join(b.stagingDir, 'config.json');
      const expected = crypto.createHash('sha256').update(await fsp.readFile(configPath)).digest('hex');
      expect(manifest).toContain(expected);
    } finally {
      await b.cleanup();
    }
  });

  it('README.txt is present and references sha256sum + minisign verification', async () => {
    const b = await bundleMod.buildBundle('demo');
    try {
      const readme = await fsp.readFile(path.join(b.stagingDir, 'README.txt'), 'utf8');
      expect(readme).toContain('sha256sum -c manifest.txt');
      expect(readme).toContain('minisign');
    } finally {
      await b.cleanup();
    }
  });

  it('refuses an unknown slug', async () => {
    await expect(bundleMod.buildBundle('does-not-exist')).rejects.toThrow(/site_not_found/);
  });

  it('refuses a malformed slug', async () => {
    await expect(bundleMod.buildBundle('Bad/Slug')).rejects.toThrow(/invalid_slug/);
  });
});

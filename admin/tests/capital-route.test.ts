/**
 * v0.0.82 — capital tracker `/capital/me` filtering contract.
 *
 * Builds a minimal scratch site with a Capital block + two rows,
 * boots a single host-api Fastify app via buildApp(), and confirms:
 *
 *   1. Without the session cookie → 401.
 *   2. With a session cookie that doesn't match any row → 404.
 *   3. With a matching cookie → 200 + only that row's figures
 *      (the other LP's row is NOT in the response payload anywhere).
 *   4. NAV history is emitted only when show_nav_history is true.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

// Test boots the real host-api fastify app via buildApp(); fastify is not
// in admin/'s deps so this only runs when the host-api workspace has been
// installed locally. CI workflow `tests` runs admin's vitest in isolation
// (no host-api install) — skip cleanly there. To run locally:
//   (cd vms/host-api && npm install) && (cd admin && npm test)
let hasFastify = false;
try {
  // require.resolve throws when the package can't be located.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require.resolve('fastify');
  hasFastify = true;
} catch {
  hasFastify = false;
}

let scratch: string;
// Avoid importing fastify types in admin/ — use the App's runtime shape.
type FastifyInstanceLike = Awaited<ReturnType<typeof import('../../vms/host-api/src/index').buildApp>>;
let app: FastifyInstanceLike;
let tokenMod: typeof import('../../vms/host-api/src/lib/investor-token');

async function buildScratch() {
  scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'ff-capital-'));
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
  // Pre-populate the audit secret so the audit middleware doesn't
  // fail-closed when /capital writes a route entry.
  await fsp.writeFile(path.join(scratch, 'audit-secret'), 'b'.repeat(64));
  process.env.FF_AUDIT_SECRET_FILE = path.join(scratch, 'audit-secret');
  await fsp.mkdir(path.join(scratch, 'sites', 'demo'), { recursive: true });

  await fsp.writeFile(path.join(scratch, 'sites', 'demo', 'config.json'), JSON.stringify({
    slug: 'demo',
    schema_version: 2,
    version: 1,
    created_at: '2026-05-09T00:00:00Z',
    updated_at: '2026-05-09T00:00:00Z',
    blocks: [
      {
        id: 'cap1',
        type: 'capital',
        order: 0,
        anchor_id: 'cap',
        visible: true,
        style: { padding: 'md' },
        heading: 'Capital',
        currency: 'EUR',
        show_nav_history: true,
        rows: [
          { investor_email: 'a@fund.example', committed: 100, called: 50, distributed: 10, nav: 60, nav_history: [{ ts: '2026-01-01T00:00:00Z', nav: 50 }, { ts: '2026-05-09T00:00:00Z', nav: 60 }] },
          { investor_email: 'b@fund.example', committed: 200, called: 80, distributed: 5, nav: 120 },
        ],
      },
    ],
  }, null, 2));

  vi.resetModules();
  tokenMod = await import('../../vms/host-api/src/lib/investor-token');
  const { buildApp } = await import('../../vms/host-api/src/index');
  app = await buildApp();
}

beforeEach(buildScratch);
afterEach(async () => {
  if (app) await app.close();
  await fsp.rm(scratch, { recursive: true, force: true });
});

function withCookie(slug: string, email: string): string {
  const { token } = tokenMod.signSession(slug, email);
  return `ff_inv_${slug}=${token}`;
}

describe.skipIf(!hasFastify)('GET /sites/:slug/capital/me — filtering invariants', () => {
  it('401 without a session cookie', async () => {
    const r = await app.inject({ method: 'GET', url: '/sites/demo/capital/me', headers: { referer: 'https://demo.example/page' } });
    expect(r.statusCode).toBe(401);
  });

  it('404 when the session email has no row', async () => {
    const r = await app.inject({
      method: 'GET',
      url: '/sites/demo/capital/me',
      headers: { cookie: withCookie('demo', 'orphan@fund.example') },
    });
    expect(r.statusCode).toBe(404);
  });

  it('returns only the matching investor row', async () => {
    const r = await app.inject({
      method: 'GET',
      url: '/sites/demo/capital/me',
      headers: { cookie: withCookie('demo', 'a@fund.example') },
    });
    expect(r.statusCode).toBe(200);
    const body = r.json() as { row: { committed: number; nav: number }; currency: string };
    expect(body.currency).toBe('EUR');
    expect(body.row.committed).toBe(100);
    expect(body.row.nav).toBe(60);
    // Other LP's data MUST NOT appear anywhere in the response.
    expect(JSON.stringify(body)).not.toContain('200');  // b@fund.example committed
    expect(JSON.stringify(body)).not.toContain('b@fund.example');
  });

  it('NAV history is included when show_nav_history=true', async () => {
    const r = await app.inject({
      method: 'GET',
      url: '/sites/demo/capital/me',
      headers: { cookie: withCookie('demo', 'a@fund.example') },
    });
    const body = r.json() as { row: { nav_history?: Array<{ nav: number }> } };
    expect(body.row.nav_history).toBeDefined();
    expect(body.row.nav_history!.length).toBe(2);
  });

  it('NAV history absent for the row that has none', async () => {
    const r = await app.inject({
      method: 'GET',
      url: '/sites/demo/capital/me',
      headers: { cookie: withCookie('demo', 'b@fund.example') },
    });
    const body = r.json() as { row: { nav_history?: unknown } };
    expect(body.row.nav_history).toBeUndefined();
  });

  it('rejects expired/garbled session cookie', async () => {
    const r = await app.inject({
      method: 'GET',
      url: '/sites/demo/capital/me',
      headers: { cookie: 'ff_inv_demo=not-a-real-token' },
    });
    expect(r.statusCode).toBe(401);
  });
});

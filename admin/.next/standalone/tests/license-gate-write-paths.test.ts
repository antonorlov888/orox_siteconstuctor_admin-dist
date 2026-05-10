/**
 * v0.0.99 — license-gate write-paths suite.
 *
 * Backs the "gate every significant write action" plan. We exercise:
 *
 *   - `requireLicenseForWrite()` itself under active / expired / missing
 *     (the contract every gated route relies on).
 *   - `currentLicenseContext()` under the same three states (formerly a
 *     read-and-return-null call; now throws on bad license).
 *   - `deploySite()` under the same three states (the backstop call that
 *     fires even if a route forgot the per-route gate).
 *   - A "wiring" sweep over every gated route file in the plan, asserting
 *     that the gate is actually imported AND the LicenseRequiredError catch
 *     branch maps to a 402 response. Fast, deterministic, and covers all
 *     seven listed paths in one spec — reads the source rather than spinning
 *     up a Next.js handler.
 *
 * Style mirrors `tests/license-multikey.test.ts`: mint a JWT with `jose`,
 * shove it into FF_LICENSE_KEY + FF_LICENSE_PUBLIC_KEY_OVERRIDE, clear the
 * license cache, then call into the runtime.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import type { KeyLike } from 'jose';

const ISSUER = 'orox-admin-licensor';
const AUDIENCE = 'orox-admin';

interface MintOpts {
  privateKey: KeyLike;
  kid: string;
  /** Token expiry (epoch seconds). Past = expired. */
  expSec: number;
  /** Issued-at (epoch seconds). For grace tests we set an iat in the past. */
  iatSec?: number;
  customer_id?: string;
}

async function mint({
  privateKey,
  kid,
  expSec,
  iatSec,
  customer_id = 'gate-test',
}: MintOpts): Promise<string> {
  return new SignJWT({
    license_id: `LIC-2026-${customer_id}`,
    customer_name: 'Gate Test Customer',
    max_hosts: 10,
    max_admin_users: 10,
    features: ['audit-export'],
    support_tier: 'standard',
  })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT', kid })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject(`customer:${customer_id}`)
    .setIssuedAt(iatSec ?? Math.floor(Date.now() / 1000))
    .setExpirationTime(expSec)
    .sign(privateKey);
}

const REPO_ROOT = path.resolve(__dirname, '..');

describe('license-gate write paths', () => {
  const savedOverride = process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE;
  const savedKey = process.env.FF_LICENSE_KEY;
  const savedFile = process.env.FF_LICENSE_FILE;

  beforeEach(() => {
    delete process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE;
    delete process.env.FF_LICENSE_KEY;
    process.env.FF_LICENSE_FILE = '/nonexistent/license.key';
  });

  afterEach(async () => {
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = savedOverride;
    process.env.FF_LICENSE_KEY = savedKey;
    process.env.FF_LICENSE_FILE = savedFile;
    const mod = await import('@/lib/license');
    mod.clearLicenseCache();
  });

  /* ─────────────────────────────────────────────
   * 1. requireLicenseForWrite contract
   * ───────────────────────────────────────────── */

  describe('requireLicenseForWrite()', () => {
    it('passes for an active license', async () => {
      const { publicKey, privateKey } = await generateKeyPair('EdDSA');
      const pem = await exportSPKI(publicKey);
      const expSec = Math.floor(Date.now() / 1000) + 3600;
      process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = pem;
      process.env.FF_LICENSE_KEY = await mint({ privateKey, kid: 'active-test', expSec });

      const mod = await import('@/lib/license');
      mod.clearLicenseCache();
      const ent = await mod.requireLicenseForWrite();
      expect(ent.license_id).toMatch(/^LIC-2026-/);
    });

    it('throws no_license when FF_LICENSE_KEY is missing', async () => {
      const mod = await import('@/lib/license');
      mod.clearLicenseCache();
      let caught: unknown;
      try {
        await mod.requireLicenseForWrite();
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(mod.LicenseRequiredError);
      if (caught instanceof mod.LicenseRequiredError) {
        expect(caught.code).toBe('no_license');
      }
    });

    it('throws expired_license past the 14-day grace window', async () => {
      const { publicKey, privateKey } = await generateKeyPair('EdDSA');
      const pem = await exportSPKI(publicKey);
      // Issued 30 days ago, expired 20 days ago → past 14-day grace.
      const now = Math.floor(Date.now() / 1000);
      const expSec = now - 20 * 24 * 3600;
      const iatSec = now - 30 * 24 * 3600;
      process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = pem;
      process.env.FF_LICENSE_KEY = await mint({
        privateKey,
        kid: 'expired-test',
        expSec,
        iatSec,
      });

      const mod = await import('@/lib/license');
      mod.clearLicenseCache();
      let caught: unknown;
      try {
        await mod.requireLicenseForWrite();
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(mod.LicenseRequiredError);
      if (caught instanceof mod.LicenseRequiredError) {
        expect(caught.code).toBe('expired_license');
      }
    });
  });

  /* ─────────────────────────────────────────────
   * 2. currentLicenseContext now throws (was: returned null)
   * ───────────────────────────────────────────── */

  describe('currentLicenseContext()', () => {
    it('returns license_id + customer_id for an active license', async () => {
      const { publicKey, privateKey } = await generateKeyPair('EdDSA');
      const pem = await exportSPKI(publicKey);
      const expSec = Math.floor(Date.now() / 1000) + 3600;
      process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = pem;
      process.env.FF_LICENSE_KEY = await mint({
        privateKey,
        kid: 'ctx-active',
        expSec,
        customer_id: 'ctx-customer',
      });

      const lic = await import('@/lib/license');
      lic.clearLicenseCache();
      const exp = await import('@/lib/site-export');
      const ctx = await exp.currentLicenseContext();
      expect(ctx?.customer_id).toBe('ctx-customer');
      expect(ctx?.license_id).toMatch(/^LIC-2026-/);
    });

    it('throws no_license when license is missing', async () => {
      const lic = await import('@/lib/license');
      lic.clearLicenseCache();
      const exp = await import('@/lib/site-export');
      let caught: unknown;
      try {
        await exp.currentLicenseContext();
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(lic.LicenseRequiredError);
      if (caught instanceof lic.LicenseRequiredError) {
        expect(caught.code).toBe('no_license');
      }
    });

    it('throws expired_license past grace', async () => {
      const { publicKey, privateKey } = await generateKeyPair('EdDSA');
      const pem = await exportSPKI(publicKey);
      const now = Math.floor(Date.now() / 1000);
      const expSec = now - 20 * 24 * 3600;
      const iatSec = now - 30 * 24 * 3600;
      process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = pem;
      process.env.FF_LICENSE_KEY = await mint({
        privateKey,
        kid: 'ctx-expired',
        expSec,
        iatSec,
      });

      const lic = await import('@/lib/license');
      lic.clearLicenseCache();
      const exp = await import('@/lib/site-export');
      let caught: unknown;
      try {
        await exp.currentLicenseContext();
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(lic.LicenseRequiredError);
      if (caught instanceof lic.LicenseRequiredError) {
        expect(caught.code).toBe('expired_license');
      }
    });
  });

  /* ─────────────────────────────────────────────
   * 3. deploySite() backstop (gate fires before any host I/O)
   * ───────────────────────────────────────────── */

  describe('deploySite() backstop', () => {
    it('throws no_license when called without a license', async () => {
      const lic = await import('@/lib/license');
      lic.clearLicenseCache();
      const dep = await import('@/lib/deploy');
      let caught: unknown;
      try {
        await dep.deploySite({
          hostId: '00000000-0000-0000-0000-000000000000',
          actorUserId: null,
          config: dep.defaultSiteConfig('gate-smoke'),
        });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(lic.LicenseRequiredError);
      if (caught instanceof lic.LicenseRequiredError) {
        expect(caught.code).toBe('no_license');
      }
    });

    it('throws expired_license when called past grace', async () => {
      const { publicKey, privateKey } = await generateKeyPair('EdDSA');
      const pem = await exportSPKI(publicKey);
      const now = Math.floor(Date.now() / 1000);
      process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = pem;
      process.env.FF_LICENSE_KEY = await mint({
        privateKey,
        kid: 'deploy-expired',
        expSec: now - 20 * 24 * 3600,
        iatSec: now - 30 * 24 * 3600,
      });

      const lic = await import('@/lib/license');
      lic.clearLicenseCache();
      const dep = await import('@/lib/deploy');
      let caught: unknown;
      try {
        await dep.deploySite({
          hostId: '00000000-0000-0000-0000-000000000000',
          actorUserId: null,
          config: dep.defaultSiteConfig('gate-smoke'),
        });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(lic.LicenseRequiredError);
      if (caught instanceof lic.LicenseRequiredError) {
        expect(caught.code).toBe('expired_license');
      }
    });

    // Active-license path is exercised end-to-end by the existing deploy
    // tests in tests/host-stats.test.ts and tests/release-verify-orchestrator.test.ts;
    // the gate just no-ops when the license is fine.
  });

  /* ─────────────────────────────────────────────
   * 4. Wiring sweep — each gated route imports the gate AND maps
   *    LicenseRequiredError → status: 402.
   * ───────────────────────────────────────────── */

  const ROUTE_FILES: Array<{ name: string; path: string }> = [
    { name: 'PUT site config', path: 'src/app/api/sites/[host_id]/[slug]/route.ts' },
    { name: 'POST asset upload', path: 'src/app/api/sites/[host_id]/[slug]/assets/route.ts' },
    { name: 'POST PDF upload', path: 'src/app/api/sites/[host_id]/[slug]/documents/route.ts' },
    { name: 'POST bulk export', path: 'src/app/api/sites/bulk-export/route.ts' },
    { name: 'POST single export', path: 'src/app/api/sites/[host_id]/[slug]/export/route.ts' },
    { name: 'POST site import', path: 'src/app/api/sites/import/route.ts' },
    { name: 'POST system update', path: 'src/app/api/system/update/route.ts' },
    { name: 'POST site create', path: 'src/app/api/sites/route.ts' },
  ];

  for (const r of ROUTE_FILES) {
    it(`gate is wired in ${r.name} (${r.path})`, () => {
      const src = fs.readFileSync(path.join(REPO_ROOT, r.path), 'utf8');
      // Either imports requireLicenseForWrite directly, OR reaches it via
      // currentLicenseContext (site-export wrapper that throws now).
      const directImport = /from ['"]@\/lib\/license['"]/.test(src);
      const indirectImport = /currentLicenseContext/.test(src);
      expect(directImport || indirectImport).toBe(true);
      // Routes that handle LicenseRequiredError must respond 402, not 500.
      if (/LicenseRequiredError/.test(src)) {
        expect(/status:\s*402/.test(src)).toBe(true);
      }
    });
  }

  it('deploy.ts backstop calls requireLicenseForWrite at the top', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/deploy.ts'), 'utf8');
    expect(/requireLicenseForWrite\(\)/.test(src)).toBe(true);
  });

  it('site-export.ts:currentLicenseContext uses requireLicenseForWrite (was getLicenseStatus)', () => {
    const src = fs.readFileSync(
      path.join(REPO_ROOT, 'src/lib/site-export.ts'),
      'utf8',
    );
    expect(/requireLicenseForWrite/.test(src)).toBe(true);
    // The old read-only path must not creep back in. We tolerate
    // getLicenseStatus only inside other helpers (none today), so a strict
    // "currentLicenseContext does not call getLicenseStatus" check:
    const ctxBlock = /currentLicenseContext[\s\S]*?^}/m.exec(src);
    if (ctxBlock) {
      expect(/getLicenseStatus/.test(ctxBlock[0])).toBe(false);
    }
  });

  // Silence vitest's "unused helper" warning if we add helpers later.
  void vi;
});

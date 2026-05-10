/**
 * License multi-key verification — admin must accept JWTs signed by EITHER
 * the offline production key OR the WECO trial key (server-side mint at
 * weco.nexaxt.com). Without this the trial-issuance flow can deliver a
 * working JWT to a customer's inbox that admin then refuses to load.
 *
 * The trial pubkey is pinned in admin/src/lib/license.ts; this test exercises
 * the verify path end-to-end via FF_LICENSE_PUBLIC_KEY_OVERRIDE so it
 * runs without depending on the actual private key (which lives on the
 * WECO API host and never enters this repo).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import type { KeyLike } from 'jose';

const ISSUER = 'orox-admin-licensor';
const AUDIENCE = 'orox-admin';

async function mint(privateKey: KeyLike, kid: string, expSec: number): Promise<string> {
  return new SignJWT({
    license_id: 'LIC-2026-multikey-1',
    customer_name: 'Multi-key Test Customer',
    max_hosts: 2,
    max_admin_users: 2,
    features: [],
    support_tier: 'none',
  })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT', kid })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject('customer:multikey-test')
    .setIssuedAt(Math.floor(Date.now() / 1000))
    .setExpirationTime(expSec)
    .sign(privateKey);
}

describe('License multi-key verify', () => {
  const savedOverride = process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE;
  const savedKey = process.env.FF_LICENSE_KEY;

  beforeEach(() => {
    delete process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE;
    delete process.env.FF_LICENSE_KEY;
  });

  afterEach(async () => {
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = savedOverride;
    process.env.FF_LICENSE_KEY = savedKey;
    const mod = await import('@/lib/license');
    mod.clearLicenseCache();
  });

  it('accepts a JWT signed by the override key (dev path)', async () => {
    const { publicKey, privateKey } = await generateKeyPair('EdDSA');
    const pem = await exportSPKI(publicKey);
    const expSec = Math.floor(Date.now() / 1000) + 3600;
    const jwt = await mint(privateKey, 'override-test', expSec);

    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = pem;
    process.env.FF_LICENSE_KEY = jwt;

    const mod = await import('@/lib/license');
    mod.clearLicenseCache();
    const status = await mod.getLicenseStatus({ force: true });
    expect(status.kind).toBe('active');
  });

  it('rejects a JWT whose signing key is not in the pinned set', async () => {
    const { privateKey } = await generateKeyPair('EdDSA');
    const expSec = Math.floor(Date.now() / 1000) + 3600;
    const jwt = await mint(privateKey, 'unknown-test', expSec);

    process.env.FF_LICENSE_KEY = jwt;
    // No override — only the embedded prod placeholder + trial key are tried,
    // and neither matches this random one-off keypair.

    const mod = await import('@/lib/license');
    mod.clearLicenseCache();
    const status = await mod.getLicenseStatus({ force: true });
    expect(status.kind).toBe('invalid');
    if (status.kind === 'invalid') {
      expect(status.reason).toMatch(/Signature or claims mismatch/);
    }
  });

  it('still surfaces missing-license when no FF_LICENSE_KEY/file is present', async () => {
    delete process.env.FF_LICENSE_KEY;
    delete process.env.FF_LICENSE_FILE;
    const mod = await import('@/lib/license');
    mod.clearLicenseCache();
    // Point FF_LICENSE_FILE at /dev/null so the file-fallback can't find
    // anything on a dev machine that happens to have /etc/ff-admin/license.key.
    process.env.FF_LICENSE_FILE = '/nonexistent/license.key';
    const status = await mod.getLicenseStatus({ force: true });
    expect(status.kind).toBe('missing');
  });
});

/**
 * v0.1.0 — license-bound KEK suite.
 *
 * Plan F invariants:
 *   1. Same license → deterministic KEK.
 *   2. Different licenses → different KEKs.
 *   3. v=2 round-trip encrypt/decrypt works under the same loaded license.
 *   4. v1 → v2 migration: row encrypted under raw MASTER_SECRET (v=1) is
 *      readable under the new HKDF KEK (v=2) after manual rekey via
 *      encryptWithKek/decryptWithKek primitives.
 *   5. Rotation rekey: row encrypted under license-A's KEK becomes
 *      readable under license-B's KEK after a rotate-style rekey, AND
 *      decrypt-under-A fails for the rekeyed blob.
 *   6. Boot path: getLicenseSignatureBytes() (sync access) throws
 *      LicenseRequiredError when the cache is empty (e.g. server started
 *      with a missing/invalid license).
 *
 * Style mirrors `tests/license-multikey.test.ts`: mint a JWT with `jose`,
 * shove it into FF_LICENSE_KEY + FF_LICENSE_PUBLIC_KEY_OVERRIDE, clear the
 * caches, then call into the runtime.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import type { KeyLike } from 'jose';

const ISSUER = 'orox-admin-licensor';
const AUDIENCE = 'orox-admin';

interface MintArgs {
  privateKey: KeyLike;
  kid: string;
  customer_id?: string;
  expSec?: number;
}

async function mint({
  privateKey,
  kid,
  customer_id = 'kek-test',
  expSec,
}: MintArgs): Promise<string> {
  const exp = expSec ?? Math.floor(Date.now() / 1000) + 3600;
  return new SignJWT({
    license_id: `LIC-2026-${customer_id}`,
    customer_name: 'KEK Test Customer',
    max_hosts: 5,
    max_admin_users: 5,
    features: [],
    support_tier: 'standard',
  })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT', kid })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject(`customer:${customer_id}`)
    .setIssuedAt(Math.floor(Date.now() / 1000))
    .setExpirationTime(exp)
    .sign(privateKey);
}

describe('license-bound KEK v2', () => {
  const savedOverride = process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE;
  const savedKey = process.env.FF_LICENSE_KEY;
  const savedFile = process.env.FF_LICENSE_FILE;
  const savedMaster = process.env.MASTER_SECRET;

  beforeEach(() => {
    delete process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE;
    delete process.env.FF_LICENSE_KEY;
    process.env.FF_LICENSE_FILE = '/nonexistent/license.key';
    // Use a deterministic MASTER_SECRET so KEK derivation is testable.
    process.env.MASTER_SECRET =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  afterEach(async () => {
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = savedOverride;
    process.env.FF_LICENSE_KEY = savedKey;
    process.env.FF_LICENSE_FILE = savedFile;
    process.env.MASTER_SECRET = savedMaster;
    const lic = await import('@/lib/license');
    lic.clearLicenseCache();
    const ms = await import('@/lib/master-secret');
    ms._resetCache();
  });

  /* ─────────────────────────────────────────────
   * 1. Determinism
   * ───────────────────────────────────────────── */
  it('1. same license JWT → identical KEK across calls', async () => {
    const { publicKey, privateKey } = await generateKeyPair('EdDSA');
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = await exportSPKI(publicKey);
    process.env.FF_LICENSE_KEY = await mint({ privateKey, kid: 'det-1' });

    const lic = await import('@/lib/license');
    lic.clearLicenseCache();
    await lic.loadLicenseSignature();

    const c = await import('@/lib/crypto');
    const k1 = c.getEffectiveKek(2);
    const k2 = c.getEffectiveKek(2);
    expect(k1.length).toBe(32);
    expect(k1.equals(k2)).toBe(true);
  });

  /* ─────────────────────────────────────────────
   * 2. Distinctness
   * ───────────────────────────────────────────── */
  it('2. different license JWTs → different KEKs', async () => {
    const { publicKey, privateKey } = await generateKeyPair('EdDSA');
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = await exportSPKI(publicKey);

    process.env.FF_LICENSE_KEY = await mint({ privateKey, kid: 'distinct-A' });
    const lic = await import('@/lib/license');
    lic.clearLicenseCache();
    await lic.loadLicenseSignature();
    const c = await import('@/lib/crypto');
    const kA = c.getEffectiveKek(2);

    process.env.FF_LICENSE_KEY = await mint({
      privateKey,
      kid: 'distinct-B',
      customer_id: 'second',
    });
    lic.clearLicenseCache();
    await lic.loadLicenseSignature();
    const kB = c.getEffectiveKek(2);

    expect(kA.equals(kB)).toBe(false);
  });

  /* ─────────────────────────────────────────────
   * 3. v=2 encrypt/decrypt round-trip
   * ───────────────────────────────────────────── */
  it('3. v=2 round-trip — encrypt + decrypt under same loaded license', async () => {
    const { publicKey, privateKey } = await generateKeyPair('EdDSA');
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = await exportSPKI(publicKey);
    process.env.FF_LICENSE_KEY = await mint({ privateKey, kid: 'rt-1' });

    const lic = await import('@/lib/license');
    lic.clearLicenseCache();
    await lic.loadLicenseSignature();

    const c = await import('@/lib/crypto');
    const aad = 'host-uuid-abc';
    const blob = c.encrypt('ssh-private-key-bytes', aad, 2);
    expect(c.decrypt(blob, aad, 2)).toBe('ssh-private-key-bytes');
  });

  /* ─────────────────────────────────────────────
   * 4. v1 → v2 migration
   * ───────────────────────────────────────────── */
  it('4. v1 row decrypts under v=1, re-encrypts under v=2 after migration', async () => {
    const { publicKey, privateKey } = await generateKeyPair('EdDSA');
    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = await exportSPKI(publicKey);
    process.env.FF_LICENSE_KEY = await mint({ privateKey, kid: 'mig-1' });

    const lic = await import('@/lib/license');
    lic.clearLicenseCache();
    await lic.loadLicenseSignature();

    const c = await import('@/lib/crypto');
    const aad = 'host-mig-1';
    const plaintext = 'bearer-token-original';
    // v=1 row: raw MASTER_SECRET KEK.
    const v1Blob = c.encrypt(plaintext, aad, 1);
    expect(c.decrypt(v1Blob, aad, 1)).toBe(plaintext);
    // Migration: decrypt under v=1, re-encrypt under v=2. Mirrors the loop
    // inside scripts/migrate-rekey-v2.ts.
    const decrypted = c.decrypt(v1Blob, aad, 1);
    const v2Blob = c.encrypt(decrypted, aad, 2);
    expect(v1Blob).not.toBe(v2Blob);
    expect(c.decrypt(v2Blob, aad, 2)).toBe(plaintext);
  });

  /* ─────────────────────────────────────────────
   * 5. Rotation rekey
   * ───────────────────────────────────────────── */
  it('5. rotation: row under license-A → readable under license-B after rekey, A fails', async () => {
    const { publicKey: pubA, privateKey: privA } = await generateKeyPair('EdDSA');
    const pemA = await exportSPKI(pubA);

    process.env.FF_LICENSE_PUBLIC_KEY_OVERRIDE = pemA;
    process.env.FF_LICENSE_KEY = await mint({ privateKey: privA, kid: 'rot-A', customer_id: 'A' });

    const lic = await import('@/lib/license');
    lic.clearLicenseCache();
    await lic.loadLicenseSignature();

    const c = await import('@/lib/crypto');
    const aad = 'host-rot-1';
    const plaintext = 'rotation-secret';
    const aBlob = c.encrypt(plaintext, aad, 2);
    expect(c.decrypt(aBlob, aad, 2)).toBe(plaintext);

    // Rotate to license B (under the same key pair so verification still
    // passes against the override pubkey). Different `kid` AND a fresh iat
    // produce a different signature.
    const tokenB = await mint({
      privateKey: privA,
      kid: 'rot-B',
      customer_id: 'A',
      expSec: Math.floor(Date.now() / 1000) + 7200,
    });

    // Pre-rotation rekey (mirrors rotate route):
    const oldSig = await lic.loadLicenseSignature();
    const newSig = lic.extractLicenseSignatureFromToken(tokenB);
    expect(oldSig.equals(newSig)).toBe(false);
    const oldKek = c.deriveKekV2FromSig(oldSig);
    const newKek = c.deriveKekV2FromSig(newSig);
    const rekeyed = c.encryptWithKek(c.decryptWithKek(aBlob, aad, oldKek), aad, newKek);

    // Swap cache to license B.
    process.env.FF_LICENSE_KEY = tokenB;
    lic.clearLicenseCache();
    await lic.loadLicenseSignature();

    // Rekeyed blob must decrypt under the NEW KEK.
    expect(c.decrypt(rekeyed, aad, 2)).toBe(plaintext);

    // And must NOT decrypt under the OLD KEK (we already discarded it from
    // the cache, so we rebuild via the helper for the negative test).
    expect(() => c.decryptWithKek(rekeyed, aad, oldKek)).toThrow();
  });

  /* ─────────────────────────────────────────────
   * 6. License-missing → sync access throws
   * ───────────────────────────────────────────── */
  it('6. missing license → getLicenseSignatureBytes throws no_license', async () => {
    delete process.env.FF_LICENSE_KEY;
    const lic = await import('@/lib/license');
    lic.clearLicenseCache();
    let caught: unknown;
    try {
      lic.getLicenseSignatureBytes();
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(lic.LicenseRequiredError);
    if (caught instanceof lic.LicenseRequiredError) {
      expect(caught.code).toBe('no_license');
    }
    // And loadLicenseSignature() refuses too — boot path catches this and
    // refuses to bring the server up.
    let bootCaught: unknown;
    try {
      await lic.loadLicenseSignature();
    } catch (e) {
      bootCaught = e;
    }
    expect(bootCaught).toBeInstanceOf(lic.LicenseRequiredError);
  });
});

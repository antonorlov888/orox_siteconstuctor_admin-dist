/**
 * AES-256-GCM envelope-encryption round-trip with AAD binding.
 *
 * Why these tests matter: SECURITY.md and weco.nexaxt.com claim that every
 * sensitive column is encrypted with AAD bound to the owning row, and that
 * the AAD-binding lint (admin/scripts/check-aad-binding.ts) makes this
 * invariant CI-enforced. These tests prove the underlying crypto behaves
 * the way the marketing claims it does.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';

beforeAll(() => {
  // crypto.ts requires MASTER_SECRET in env. Use a stable test value so the
  // tests are deterministic — never reuse this in any real environment.
  if (!process.env.MASTER_SECRET) {
    process.env.MASTER_SECRET = randomBytes(32).toString('hex');
  }
});

describe('crypto.encrypt/decrypt — AES-256-GCM with AAD', () => {
  it('round-trips a plaintext when AAD matches', async () => {
    const { encrypt, decrypt } = await import('../src/lib/crypto');
    const blob = encrypt('the-quick-brown-fox', 'host:abc123');
    const back = decrypt(blob, 'host:abc123');
    expect(back).toBe('the-quick-brown-fox');
  });

  it('rejects decryption when AAD differs (one bit changed)', async () => {
    const { encrypt, decrypt } = await import('../src/lib/crypto');
    const blob = encrypt('secret-bearer-token', 'host:abc123');
    expect(() => decrypt(blob, 'host:abc124')).toThrow();
  });

  it('rejects decryption when AAD is empty against bound row', async () => {
    const { encrypt, decrypt } = await import('../src/lib/crypto');
    const blob = encrypt('secret', 'user:42');
    expect(() => decrypt(blob, '')).toThrow();
  });

  it('produces different ciphertexts for the same plaintext (random IV)', async () => {
    const { encrypt } = await import('../src/lib/crypto');
    const a = encrypt('repeat-me', 'aad');
    const b = encrypt('repeat-me', 'aad');
    expect(a).not.toBe(b);
  });

  it('encryptJson/decryptJson round-trips a structured value', async () => {
    const { encryptJson, decryptJson } = await import('../src/lib/crypto');
    const obj = { ssh_user: 'adminff', ssh_key: '-----BEGIN PRIVATE KEY-----\nXXX', ssh_port: 22 };
    const blob = encryptJson(obj, 'host:xyz');
    const back = decryptJson<typeof obj>(blob, 'host:xyz');
    expect(back).toEqual(obj);
  });

  it('detects tampered ciphertext (auth tag failure)', async () => {
    const { encrypt, decrypt } = await import('../src/lib/crypto');
    const blob = encrypt('untampered', 'aad-1');
    // Flip one byte in the middle (after IV/version, in the cipher area).
    const buf = Buffer.from(blob, 'base64url');
    buf[20] = buf[20] ^ 0x01;
    const tampered = buf.toString('base64url');
    expect(() => decrypt(tampered, 'aad-1')).toThrow();
  });
});

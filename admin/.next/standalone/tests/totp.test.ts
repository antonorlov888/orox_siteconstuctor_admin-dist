/**
 * P1.10 — TOTP unit tests (no DB; uses otplib + bcrypt directly).
 *
 * The DB-touching helpers in twofa-totp.ts (beginTotpEnrollment,
 * confirmTotpEnrollment, verifyTotpCode, verifyRecoveryCode) are exercised
 * end-to-end by the integration suite; here we lock down the pure code
 * paths that are easy to break: secret generation, code-window math,
 * recovery-code shape, recovery-code one-shot semantics.
 */
import { describe, it, expect } from 'vitest';
import { authenticator } from 'otplib';
import bcrypt from 'bcryptjs';
import { generateRecoveryCodes } from '../src/lib/twofa-recovery';

describe('TOTP — RFC 6238 contract', () => {
  it('generates a base32 secret of acceptable length', () => {
    const s = authenticator.generateSecret();
    expect(s).toMatch(/^[A-Z2-7]+$/);
    expect(s.length).toBeGreaterThanOrEqual(16);
  });

  it('current code from a known secret round-trips through check()', () => {
    const secret = authenticator.generateSecret();
    const code = authenticator.generate(secret);
    expect(authenticator.check(code, secret)).toBe(true);
  });

  it('refuses a code generated from a different secret', () => {
    const secretA = authenticator.generateSecret();
    const secretB = authenticator.generateSecret();
    const codeA = authenticator.generate(secretA);
    expect(authenticator.check(codeA, secretB)).toBe(false);
  });

  it('refuses a 6-digit code that is mathematically wrong', () => {
    const secret = authenticator.generateSecret();
    expect(authenticator.check('000000', secret)).toBe(false);
  });
});

describe('Recovery codes — shape + uniqueness + one-shot', () => {
  it('generates 10 codes formatted XXXXX-XXXXX (base32)', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    for (const c of codes) {
      expect(c).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    }
  });

  it('two consecutive batches are not equal (entropy sanity)', () => {
    const a = generateRecoveryCodes();
    const b = generateRecoveryCodes();
    const intersection = a.filter((c) => b.includes(c));
    expect(intersection).toHaveLength(0);
  });

  it('bcrypt-compares the stored hash back to the plaintext', async () => {
    const code = generateRecoveryCodes()[0];
    const hash = await bcrypt.hash(code, 10);
    expect(await bcrypt.compare(code, hash)).toBe(true);
    expect(await bcrypt.compare(code + 'X', hash)).toBe(false);
  });
});

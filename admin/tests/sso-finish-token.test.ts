/**
 * v0.0.35 — sso-finish token round-trip + tamper detection.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { signSsoFinishToken, verifySsoFinishToken } from '../src/lib/sso-finish-token';

describe('sso-finish token', () => {
  let savedSecret: string | undefined;
  beforeEach(() => {
    savedSecret = process.env.NEXTAUTH_SECRET;
    process.env.NEXTAUTH_SECRET = 'a'.repeat(64);
  });
  afterEach(() => {
    if (savedSecret === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = savedSecret;
  });

  it('round-trips correctly', () => {
    const token = signSsoFinishToken({
      uid: 'u-1',
      email: 'a@b.com',
      mode: 'saml',
      jti: 'j-1',
    });
    const payload = verifySsoFinishToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.uid).toBe('u-1');
    expect(payload?.email).toBe('a@b.com');
    expect(payload?.mode).toBe('saml');
    expect(payload?.jti).toBe('j-1');
  });

  it('rejects a wrong-secret token', () => {
    const token = signSsoFinishToken({
      uid: 'u-1',
      email: 'a@b.com',
      mode: 'oidc',
      jti: 'j-1',
    });
    process.env.NEXTAUTH_SECRET = 'b'.repeat(64);
    expect(verifySsoFinishToken(token)).toBeNull();
  });

  it('rejects a tampered body', () => {
    const token = signSsoFinishToken({
      uid: 'u-1',
      email: 'a@b.com',
      mode: 'saml',
      jti: 'j-1',
    });
    const idx = token.lastIndexOf('.');
    const body = token.slice(0, idx);
    const sig = token.slice(idx + 1);
    // flip the first byte of body
    const tamperedBody = body.charAt(0) === 'A' ? 'B' + body.slice(1) : 'A' + body.slice(1);
    expect(verifySsoFinishToken(`${tamperedBody}.${sig}`)).toBeNull();
  });

  it('rejects an expired token', () => {
    const original = Date.now;
    Date.now = () => 0;
    try {
      const token = signSsoFinishToken({
        uid: 'u-1',
        email: 'a@b.com',
        mode: 'oidc',
        jti: 'j-1',
      });
      // Fast-forward 5 minutes.
      Date.now = () => 5 * 60 * 1000;
      expect(verifySsoFinishToken(token)).toBeNull();
    } finally {
      Date.now = original;
    }
  });

  it('returns null on missing dot', () => {
    expect(verifySsoFinishToken('nodothere')).toBeNull();
  });
});

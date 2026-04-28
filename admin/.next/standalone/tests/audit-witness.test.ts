/**
 * v0.0.32 — Ed25519 audit-chain witness signing + verification.
 *
 * The auditor's #12 self-disclosed weakness: leak of FF_AUDIT_SECRET +
 * DATABASE_URL was enough to rewrite history because the verifier had
 * nothing else to check. The witness signature gives the verifier a
 * second, independent root of trust. These tests lock the contract.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import {
  signWitness,
  verifyWitness,
  witnessPayload,
  _resetWitnessCache,
} from '../src/lib/audit-witness';

describe('audit-witness Ed25519', () => {
  beforeEach(() => {
    _resetWitnessCache();
    delete process.env.FF_AUDIT_WITNESS_KEY;
    delete process.env.FF_AUDIT_WITNESS_REQUIRED;
  });

  it('returns empty sig when no key configured', () => {
    const r = signWitness(BigInt(1), '', 'aa'.repeat(32));
    expect(r.sig).toBe('');
    expect(r.keyId).toBe('');
  });

  it('signs + verifies a round-trip via env: provider', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const privPem = (privateKey.export({ type: 'pkcs8', format: 'pem' }) as string).replace(
      /\n/g,
      '\\n',
    );
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }) as string;
    process.env.FF_AUDIT_WITNESS_KEY = 'env:TEST_WITNESS_PEM';
    process.env.TEST_WITNESS_PEM = privPem;

    const r = signWitness(BigInt(42), 'prevmac123', 'mac456789');
    expect(r.sig.length).toBeGreaterThan(40);
    expect(r.keyId).toBe('env:TEST_WITNESS_PEM');

    const ok = verifyWitness(pubPem, BigInt(42), 'prevmac123', 'mac456789', r.sig);
    expect(ok).toBe(true);
  });

  it('rejects a tampered seq', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const privPem = (privateKey.export({ type: 'pkcs8', format: 'pem' }) as string).replace(
      /\n/g,
      '\\n',
    );
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }) as string;
    process.env.FF_AUDIT_WITNESS_KEY = 'env:TEST_WITNESS_PEM2';
    process.env.TEST_WITNESS_PEM2 = privPem;

    const r = signWitness(BigInt(1), '', 'mac1');
    expect(verifyWitness(pubPem, BigInt(2), '', 'mac1', r.sig)).toBe(false);
  });

  it('rejects a tampered mac', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const privPem = (privateKey.export({ type: 'pkcs8', format: 'pem' }) as string).replace(
      /\n/g,
      '\\n',
    );
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }) as string;
    process.env.FF_AUDIT_WITNESS_KEY = 'env:TEST_WITNESS_PEM3';
    process.env.TEST_WITNESS_PEM3 = privPem;

    const r = signWitness(BigInt(1), '', 'mac1');
    expect(verifyWitness(pubPem, BigInt(1), '', 'mac2', r.sig)).toBe(false);
  });

  it('rejects a sig produced by a different key', () => {
    const a = generateKeyPairSync('ed25519');
    const b = generateKeyPairSync('ed25519');
    const aPriv = (a.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string).replace(
      /\n/g,
      '\\n',
    );
    const bPub = b.publicKey.export({ type: 'spki', format: 'pem' }) as string;
    process.env.FF_AUDIT_WITNESS_KEY = 'env:TEST_WITNESS_PEM4';
    process.env.TEST_WITNESS_PEM4 = aPriv;

    const r = signWitness(BigInt(1), '', 'mac1');
    expect(verifyWitness(bPub, BigInt(1), '', 'mac1', r.sig)).toBe(false);
  });

  it('refuses non-ed25519 keys', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = (rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string).replace(
      /\n/g,
      '\\n',
    );
    process.env.FF_AUDIT_WITNESS_KEY = 'env:TEST_WITNESS_PEM_RSA';
    process.env.TEST_WITNESS_PEM_RSA = pem;
    const r = signWitness(BigInt(1), '', 'mac');
    expect(r.sig).toBe('');
  });

  it('payload is domain-separated by "auditv1|" prefix', () => {
    const p = witnessPayload(BigInt(7), 'prev', 'mac');
    expect(p.toString('utf8').startsWith('auditv1|')).toBe(true);
  });
});

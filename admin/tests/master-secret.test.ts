/**
 * P2.3 — provider routing + cache + version handling.
 *
 * Live integration tests against Vault / AWS KMS / GCP KMS are skipped
 * unless the corresponding env is configured on the runner. The unit
 * tests below lock down the provider-selection / cache / version logic
 * which is what most regressions hit.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  getProvider,
  getMasterKeySync,
  _resetCache,
  _newRandomMasterSecretHex,
} from '../src/lib/master-secret';

beforeEach(() => {
  _resetCache();
  delete process.env.MASTER_SECRET;
  delete process.env.MASTER_SECRET_PROVIDER;
  delete process.env.MASTER_SECRET_V2;
});

describe('master-secret — provider selection', () => {
  it("defaults to 'file' when MASTER_SECRET_PROVIDER unset", () => {
    expect(getProvider().name).toBe('file');
  });

  it('routes to vault when MASTER_SECRET_PROVIDER=vault', () => {
    process.env.MASTER_SECRET_PROVIDER = 'vault';
    expect(getProvider().name).toBe('vault');
  });

  it('routes to aws-kms / gcp-kms / env-cmd by name', () => {
    for (const p of ['aws-kms', 'gcp-kms', 'env-cmd'] as const) {
      process.env.MASTER_SECRET_PROVIDER = p;
      expect(getProvider().name).toBe(p);
    }
  });

  it('throws on unknown provider name', () => {
    process.env.MASTER_SECRET_PROVIDER = 'magic-cloud';
    expect(() => getProvider()).toThrow(/unknown provider/);
  });

  it('is case-insensitive on the provider name', () => {
    process.env.MASTER_SECRET_PROVIDER = 'VAULT';
    expect(getProvider().name).toBe('vault');
  });
});

describe('master-secret — file provider sync path', () => {
  it('returns 32 bytes for a valid 64-hex MASTER_SECRET', () => {
    const hex = _newRandomMasterSecretHex();
    process.env.MASTER_SECRET = hex;
    const buf = getMasterKeySync(1);
    expect(buf).toEqual(Buffer.from(hex, 'hex'));
    expect(buf.length).toBe(32);
  });

  it('throws when MASTER_SECRET is missing', () => {
    expect(() => getMasterKeySync(1)).toThrow(/MASTER_SECRET env var missing|invalid/);
  });

  it('throws when MASTER_SECRET is wrong length', () => {
    process.env.MASTER_SECRET = randomBytes(16).toString('hex'); // 32 chars
    expect(() => getMasterKeySync(1)).toThrow();
  });

  it('throws when MASTER_SECRET is not hex', () => {
    process.env.MASTER_SECRET = 'z'.repeat(64);
    expect(() => getMasterKeySync(1)).toThrow();
  });

  it('reads MASTER_SECRET_V2 for version=2', () => {
    const hex = _newRandomMasterSecretHex();
    process.env.MASTER_SECRET_V2 = hex;
    const buf = getMasterKeySync(2);
    expect(buf).toEqual(Buffer.from(hex, 'hex'));
  });

  it('caches resolved keys (env mutation between calls is masked)', () => {
    const hex = _newRandomMasterSecretHex();
    process.env.MASTER_SECRET = hex;
    const a = getMasterKeySync(1);
    const otherHex = _newRandomMasterSecretHex();
    process.env.MASTER_SECRET = otherHex;
    const b = getMasterKeySync(1);
    expect(a).toEqual(b); // cache hit
  });
});

describe('master-secret — non-file sync gate', () => {
  it('refuses sync resolve for vault provider with helpful error', () => {
    process.env.MASTER_SECRET_PROVIDER = 'vault';
    expect(() => getMasterKeySync(1)).toThrow(/Phase 2|asynchronous|async/i);
  });

  it('refuses sync resolve for aws-kms provider', () => {
    process.env.MASTER_SECRET_PROVIDER = 'aws-kms';
    expect(() => getMasterKeySync(1)).toThrow(/Phase 2|async/i);
  });
});

/**
 * v0.0.34 — FF_KEY_LOCAL_FORBID enforcement contract.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getProvider, _localProvidersForbiddenForTest } from '../src/lib/master-secret';

const ENV_KEYS = [
  'FF_KEY_LOCAL_FORBID',
  'MASTER_SECRET_LOCAL_FORBID',
  'MASTER_SECRET_PROVIDER',
];

describe('FF_KEY_LOCAL_FORBID', () => {
  let saved: Record<string, string | undefined>;
  beforeEach(() => {
    saved = {};
    for (const k of ENV_KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('default: file provider allowed', () => {
    expect(_localProvidersForbiddenForTest()).toBe(false);
    expect(getProvider().name).toBe('file');
  });

  it('FF_KEY_LOCAL_FORBID=1 + file provider → throws', () => {
    process.env.FF_KEY_LOCAL_FORBID = '1';
    process.env.MASTER_SECRET_PROVIDER = 'file';
    expect(() => getProvider()).toThrow(/forbidden/);
  });

  it('FF_KEY_LOCAL_FORBID=1 + env-cmd provider → throws', () => {
    process.env.FF_KEY_LOCAL_FORBID = '1';
    process.env.MASTER_SECRET_PROVIDER = 'env-cmd';
    expect(() => getProvider()).toThrow(/forbidden/);
  });

  it('FF_KEY_LOCAL_FORBID=1 + vault provider → ok', () => {
    process.env.FF_KEY_LOCAL_FORBID = '1';
    process.env.MASTER_SECRET_PROVIDER = 'vault';
    expect(getProvider().name).toBe('vault');
  });

  it('FF_KEY_LOCAL_FORBID=1 + aws-kms → ok', () => {
    process.env.FF_KEY_LOCAL_FORBID = '1';
    process.env.MASTER_SECRET_PROVIDER = 'aws-kms';
    expect(getProvider().name).toBe('aws-kms');
  });

  it('legacy MASTER_SECRET_LOCAL_FORBID=1 also blocks', () => {
    process.env.MASTER_SECRET_LOCAL_FORBID = '1';
    process.env.MASTER_SECRET_PROVIDER = 'file';
    expect(() => getProvider()).toThrow(/forbidden/);
  });
});

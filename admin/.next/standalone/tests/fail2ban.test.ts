/**
 * v0.0.85 — fail2ban helper input validation.
 *
 * The actual `fail2ban-client` invocations need a Linux host and root, so we
 * exercise the *guards* instead: invalid IP / unknown jail must be rejected
 * before any spawn happens. Real-VM verification lives in the iter-N
 * harness.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

let mod: typeof import('../../vms/host-api/src/lib/fail2ban');

beforeEach(async () => {
  process.env.API_TOKEN = 'test-bearer';
  process.env.FF_TOKEN_SECRET = 'a'.repeat(64);
  process.env.FF_ALLOW_DEV_TOKEN_SECRET = '1';
  vi.resetModules();
  mod = await import('../../vms/host-api/src/lib/fail2ban');
});

describe('fail2ban — input validation', () => {
  it('unban rejects bogus IP', async () => {
    const r = await mod.unban('not-an-ip', 'sshd');
    expect(r.ok).toBe(false);
    expect(r.error).toBe('invalid_ip');
  });

  it('unban rejects unknown jail', async () => {
    const r = await mod.unban('1.2.3.4', 'fake-jail');
    expect(r.ok).toBe(false);
    expect(r.error).toBe('invalid_jail');
  });

  it('ban rejects bogus IP', async () => {
    const r = await mod.ban('1.2.3', 'sshd');
    expect(r.ok).toBe(false);
    expect(r.error).toBe('invalid_ip');
  });

  it('ban rejects unknown jail', async () => {
    const r = await mod.ban('1.2.3.4', 'made-up');
    expect(r.ok).toBe(false);
    expect(r.error).toBe('invalid_jail');
  });

  it('ban accepts well-formed IPv4', async () => {
    const r = await mod.ban('1.2.3.4', 'sshd');
    // Will fail to actually spawn fail2ban-client on this dev box, but
    // that's not 'invalid_ip' or 'invalid_jail' — it's a runtime error.
    expect(r.error === 'invalid_ip' || r.error === 'invalid_jail').toBe(false);
  });

  it('ban accepts well-formed IPv6', async () => {
    const r = await mod.ban('2001:db8::1', 'sshd');
    expect(r.error === 'invalid_ip' || r.error === 'invalid_jail').toBe(false);
  });
});

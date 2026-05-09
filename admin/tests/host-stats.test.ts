/**
 * v0.0.86 — host stats sanity checks. Asserts the shape and obvious
 * invariants (used + free ≤ total, percentages within [0, 100], non-
 * negative loadavg, integer uptime). Real numbers are box-specific so
 * we can only assert structure.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

let mod: typeof import('../../vms/host-api/src/lib/host-stats');

beforeEach(async () => {
  process.env.API_TOKEN = 'test-bearer';
  process.env.FF_TOKEN_SECRET = 'a'.repeat(64);
  process.env.FF_ALLOW_DEV_TOKEN_SECRET = '1';
  vi.resetModules();
  mod = await import('../../vms/host-api/src/lib/host-stats');
});

describe('collectHostStats', () => {
  it('returns the documented shape', async () => {
    const s = await mod.collectHostStats();
    expect(typeof s.ts).toBe('string');
    expect(s.sites_disk).toBeDefined();
    expect(s.ram).toBeDefined();
    expect(s.loadavg).toHaveLength(3);
    expect(typeof s.uptime_seconds).toBe('number');
    expect(typeof s.cpus).toBe('number');
  });

  it('disk: used + free ≤ total + slack', async () => {
    const s = await mod.collectHostStats();
    if (s.sites_disk.total > 0) {
      // Filesystems reserve some blocks for root; bavail < bfree means
      // we can drift by up to ~5% on ext4. Allow a generous margin.
      expect(s.sites_disk.used + s.sites_disk.free).toBeLessThanOrEqual(s.sites_disk.total * 1.05);
    }
  });

  it('disk percent in [0, 100]', async () => {
    const s = await mod.collectHostStats();
    expect(s.sites_disk.pct_used).toBeGreaterThanOrEqual(0);
    expect(s.sites_disk.pct_used).toBeLessThanOrEqual(100);
  });

  it('ram: used + free === total', async () => {
    const s = await mod.collectHostStats();
    expect(s.ram.used + s.ram.free).toBe(s.ram.total);
  });

  it('ram percent in [0, 100]', async () => {
    const s = await mod.collectHostStats();
    expect(s.ram.pct_used).toBeGreaterThanOrEqual(0);
    expect(s.ram.pct_used).toBeLessThanOrEqual(100);
  });

  it('loadavg entries non-negative', async () => {
    const s = await mod.collectHostStats();
    for (const n of s.loadavg) expect(n).toBeGreaterThanOrEqual(0);
  });

  it('uptime is an integer second count', async () => {
    const s = await mod.collectHostStats();
    expect(Number.isInteger(s.uptime_seconds)).toBe(true);
    expect(s.uptime_seconds).toBeGreaterThan(0);
  });

  it('cpus >= 1', async () => {
    const s = await mod.collectHostStats();
    expect(s.cpus).toBeGreaterThanOrEqual(1);
  });
});

/**
 * v0.0.37 — anomaly detection contract (off-hours + bumps).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { _isOffHoursForTest } from '../src/lib/anomaly';

describe('isOffHours', () => {
  let saved: { range?: string; tz?: string; off?: string };
  beforeEach(() => {
    saved = {
      range: process.env.FF_BUSINESS_HOURS_RANGE,
      tz: process.env.FF_BUSINESS_HOURS_TZ,
      off: process.env.FF_BUSINESS_HOURS_TZ_OFFSET,
    };
  });
  afterEach(() => {
    if (saved.range === undefined) delete process.env.FF_BUSINESS_HOURS_RANGE;
    else process.env.FF_BUSINESS_HOURS_RANGE = saved.range;
    if (saved.tz === undefined) delete process.env.FF_BUSINESS_HOURS_TZ;
    else process.env.FF_BUSINESS_HOURS_TZ = saved.tz;
    if (saved.off === undefined) delete process.env.FF_BUSINESS_HOURS_TZ_OFFSET;
    else process.env.FF_BUSINESS_HOURS_TZ_OFFSET = saved.off;
  });

  it('default range 09-18 UTC: 14:00 UTC is in-hours', () => {
    delete process.env.FF_BUSINESS_HOURS_RANGE;
    delete process.env.FF_BUSINESS_HOURS_TZ;
    expect(_isOffHoursForTest(new Date('2026-04-27T14:00:00Z'))).toBe(false);
  });

  it('default range 09-18 UTC: 22:00 UTC is off-hours', () => {
    delete process.env.FF_BUSINESS_HOURS_RANGE;
    delete process.env.FF_BUSINESS_HOURS_TZ;
    expect(_isOffHoursForTest(new Date('2026-04-27T22:00:00Z'))).toBe(true);
  });

  it('default range 09-18 UTC: 03:00 UTC is off-hours', () => {
    delete process.env.FF_BUSINESS_HOURS_RANGE;
    delete process.env.FF_BUSINESS_HOURS_TZ;
    expect(_isOffHoursForTest(new Date('2026-04-27T03:00:00Z'))).toBe(true);
  });

  it('respects custom range', () => {
    process.env.FF_BUSINESS_HOURS_RANGE = '06:00-22:00';
    expect(_isOffHoursForTest(new Date('2026-04-27T20:00:00Z'))).toBe(false);
    expect(_isOffHoursForTest(new Date('2026-04-27T05:00:00Z'))).toBe(true);
  });

  it('honours TZ offset', () => {
    process.env.FF_BUSINESS_HOURS_RANGE = '09:00-18:00';
    process.env.FF_BUSINESS_HOURS_TZ = 'KZT';
    process.env.FF_BUSINESS_HOURS_TZ_OFFSET = '+05:00';
    // 09:00 KZT = 04:00 UTC → in-hours under KZT
    expect(_isOffHoursForTest(new Date('2026-04-27T04:00:00Z'))).toBe(false);
    // 22:00 KZT = 17:00 UTC → off-hours under KZT
    expect(_isOffHoursForTest(new Date('2026-04-27T17:01:00Z'))).toBe(true);
  });
});

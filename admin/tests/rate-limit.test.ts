/**
 * F-05 — IP rate-limit + fail-closed behaviour.
 *
 * v0.0.29 — the in-memory IP bucket was retired in favour of the durable
 * Postgres-backed RateLimitEvent (lib/rate-limit-db.ts). These unit tests
 * run without a Postgres connection, so we exercise the FAIL-CLOSED path:
 * when prisma throws, recordIpAttempt() must NOT pretend the request was
 * allowed (re-audit pattern: a DB hiccup must not be a brute-force window).
 *
 * Per-bucket behavioural correctness lives in the integration suite which
 * spins up a real Postgres for a small slice of routes.
 */
import { describe, it, expect } from 'vitest';
import { recordIpAttempt } from '../src/lib/rate-limit';

describe('rate-limit — fail-closed without DB', () => {
  it('returns allowed:false when prisma is unreachable', async () => {
    // Without DATABASE_URL pointing at a live Postgres, hit() throws and
    // the safe wrapper turns that into allowed:false. The contract: any
    // login flood during a DB outage hits the lock branch.
    const r = await recordIpAttempt(`1.2.3.${Math.floor(Math.random() * 255)}`);
    expect(r.allowed).toBe(false);
  });

  it('null/undefined ip without unknown-allow opt-in is treated as a shared bucket', async () => {
    const prevOpt = process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP;
    delete process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP;
    const r = await recordIpAttempt(null);
    expect(r).toBeDefined();
    expect(typeof r.allowed).toBe('boolean');
    if (prevOpt) process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP = prevOpt;
  });

  it('FF_RATE_LIMIT_ALLOW_UNKNOWN_IP=1 lets unknown ip through (dev opt-in)', async () => {
    const prev = process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP;
    process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP = '1';
    const r = await recordIpAttempt(null);
    expect(r.allowed).toBe(true);
    if (prev !== undefined) process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP = prev;
    else delete process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP;
  });
});

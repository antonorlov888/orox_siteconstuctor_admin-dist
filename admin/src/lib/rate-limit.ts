/**
 * F-05 — IP rate-limit + account-lockout bookkeeping.
 *
 * v0.0.29 — re-audit caught: this was the one rate-limiter still using
 * an in-memory Map after v0.0.28's "fix everywhere" commit. Now backed
 * by RateLimitEvent (lib/rate-limit-db.ts), so process restart no
 * longer wipes the password-spray budget.
 *
 * The wrapper is sync to keep callers' API stable. We accept the
 * sync→async lie via fire-and-forget recording: the call site uses
 * `await recordIpAttempt(...)` going forward; legacy sync callers go
 * through a thin promise stub. There are no production sync callers
 * after v0.0.29.
 */
import { hit } from './rate-limit-db';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS_PER_IP = 10;
const LOCK_MS = 15 * 60 * 1000;

export interface IpRateResult {
  allowed: boolean;
  attempts: number;
  resetAtMs: number;
}

export async function recordIpAttempt(
  ip: string | null | undefined,
): Promise<IpRateResult> {
  if (!ip || ip === 'unknown') {
    if (process.env.FF_RATE_LIMIT_ALLOW_UNKNOWN_IP === '1') {
      return { allowed: true, attempts: 0, resetAtMs: 0 };
    }
    ip = '__unknown__';
  }
  try {
    const r = await hit('login_ip', ip, {
      windowMs: WINDOW_MS,
      max: MAX_ATTEMPTS_PER_IP,
      lockMs: LOCK_MS,
    });
    return {
      allowed: r.allowed,
      attempts: r.allowed ? 1 : MAX_ATTEMPTS_PER_IP + 1,
      resetAtMs: Date.now() + (r.retryInSec ?? 0) * 1000,
    };
  } catch {
    // v0.0.29 — fail closed on Postgres outage. A login flood during a
    // DB hiccup must not bypass the limiter.
    return { allowed: false, attempts: MAX_ATTEMPTS_PER_IP + 1, resetAtMs: Date.now() + LOCK_MS };
  }
}

/** Test helper: clear the in-memory state. (Kept for back-compat — the DB
 *  store has its own reset() in rate-limit-db.) */
export function _resetIpRateLimit(): void {
  // No-op now; in-memory Map is gone. Tests that care should call
  // rate-limit-db.reset('login_ip', ip) instead.
}

// ---------- per-account lockout policy ----------

export const ACCOUNT_LOCKOUT_THRESHOLD = 5;
export const ACCOUNT_LOCKOUT_MS = 15 * 60 * 1000;

/**
 * v0.0.28 — durable rate-limit + replay-nonce store backed by Postgres.
 *
 * Single helper used by every rate-limited endpoint. Closes the re-audit
 * pattern flaw: in-memory rate limit state is wiped on every deploy, so
 * an attacker can keep brute-forcing across restarts. Same architectural
 * answer applied uniformly: write attempts to RateLimitEvent, count rows
 * in the window, lock if over budget.
 *
 * The API is intentionally generic so all three callers use the same
 * surface:
 *   - hit(bucket, subject, opts) → { allowed, retryInSec? }
 *   - replay(bucket, subject, payload, ttlMs) → boolean (true = first-seen)
 *   - reset(bucket, subject) → for tests / admin recovery
 */
import { prisma } from './db';

export interface HitOpts {
  /** Window length in ms (default 5 min). */
  windowMs?: number;
  /** Max attempts within window before locking (default 6). */
  max?: number;
  /** Lock duration after exceeding `max` (default 15 min). */
  lockMs?: number;
}

export interface HitResult {
  allowed: boolean;
  retryInSec?: number;
}

const DEFAULTS = {
  windowMs: 5 * 60 * 1000,
  max: 6,
  lockMs: 15 * 60 * 1000,
};

/**
 * Try one hit on a bucket. Returns `allowed: true` if under budget (and
 * records the attempt), or `allowed: false` with retryInSec when locked.
 *
 * Lock condition: a new "lock-marker" row is inserted as `lockUntil`
 * (an ISO timestamp encoded in payload). Subsequent calls see it and
 * refuse until `now > lockUntil`. We don't add a second column for the
 * lock to keep migrations small.
 *
 * v0.0.29 — wrapped in Serializable transaction so two concurrent
 * requests cannot both observe `recent < max` and both insert a hit
 * past the lock threshold (the re-audit TOCTOU finding).
 */
export async function hit(
  bucket: string,
  subject: string,
  opts: HitOpts = {},
): Promise<HitResult> {
  const windowMs = opts.windowMs ?? DEFAULTS.windowMs;
  const max = opts.max ?? DEFAULTS.max;
  const lockMs = opts.lockMs ?? DEFAULTS.lockMs;
  const now = Date.now();
  const windowStart = new Date(now - windowMs);
  return prisma.$transaction(
    async (tx) => {
      const lock = await tx.rateLimitEvent.findFirst({
        where: { bucket: `${bucket}:lock`, subject },
        orderBy: { ts: 'desc' },
      });
      if (lock?.payload) {
        const lockUntil = Number(lock.payload);
        if (Number.isFinite(lockUntil) && lockUntil > now) {
          return { allowed: false, retryInSec: Math.ceil((lockUntil - now) / 1000) };
        }
      }
      const recent = await tx.rateLimitEvent.count({
        where: { bucket, subject, ts: { gte: windowStart } },
      });
      if (recent >= max) {
        const lockUntil = now + lockMs;
        await tx.rateLimitEvent.create({
          data: { bucket: `${bucket}:lock`, subject, payload: String(lockUntil) },
        });
        return { allowed: false, retryInSec: Math.ceil(lockMs / 1000) };
      }
      await tx.rateLimitEvent.create({ data: { bucket, subject } });
      return { allowed: true };
    },
    { isolationLevel: 'Serializable' },
  );
}

/**
 * Record-or-reject a single-use payload (replay defence). Returns `true`
 * if the (bucket, subject, payload) tuple is new in the last `ttlMs`,
 * `false` if already seen — caller refuses on `false`.
 *
 * Used for TOTP code replay. The tuple "user:code" is recorded; replays
 * within ttlMs (default = 90s) hit the unique-by-recent-ts test and fail.
 *
 * v0.0.29 — wrapped in Serializable transaction. Without it, two concurrent
 * verifyTotpCode calls with the same code could both pass the `findFirst`
 * miss and both insert; second insert wins, but the first request would
 * have already proceeded with `fresh=true`. Serializable forces one to
 * retry/abort.
 */
export async function replay(
  bucket: string,
  subject: string,
  payload: string,
  ttlMs = 90_000,
): Promise<boolean> {
  const since = new Date(Date.now() - ttlMs);
  return prisma.$transaction(
    async (tx) => {
      const seen = await tx.rateLimitEvent.findFirst({
        where: { bucket, subject, payload, ts: { gte: since } },
      });
      if (seen) return false;
      await tx.rateLimitEvent.create({ data: { bucket, subject, payload } });
      return true;
    },
    { isolationLevel: 'Serializable' },
  );
}

/** Test / admin helper. Clears every row for a (bucket, subject). */
export async function reset(bucket: string, subject: string): Promise<void> {
  await prisma.rateLimitEvent.deleteMany({
    where: { OR: [{ bucket }, { bucket: `${bucket}:lock` }], subject },
  });
}

/**
 * Cron-callable cleanup. Drops everything older than `olderThanMs`.
 * Default 24h is safe for all current buckets (max window is 20 min).
 */
export async function purgeOld(olderThanMs = 24 * 60 * 60 * 1000): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const r = await prisma.rateLimitEvent.deleteMany({ where: { ts: { lt: cutoff } } });
  return r.count;
}

/**
 * v0.0.29 — fail-CLOSED safe wrappers. The bare `hit()` and `replay()`
 * throw on a Postgres outage; route handlers catch that and return 503
 * instead of letting a 500 surface (which a brute-force attacker would
 * happily retry past). Returns `ok:false, status:503` on infra failure.
 */
export type SafeResult<T> = { ok: true; value: T } | { ok: false; status: 503 };

export async function safeHit(
  bucket: string,
  subject: string,
  opts?: HitOpts,
): Promise<SafeResult<HitResult>> {
  try {
    return { ok: true, value: await hit(bucket, subject, opts) };
  } catch {
    return { ok: false, status: 503 };
  }
}

export async function safeReplay(
  bucket: string,
  subject: string,
  payload: string,
  ttlMs?: number,
): Promise<SafeResult<boolean>> {
  try {
    return { ok: true, value: await replay(bucket, subject, payload, ttlMs) };
  } catch {
    return { ok: false, status: 503 };
  }
}

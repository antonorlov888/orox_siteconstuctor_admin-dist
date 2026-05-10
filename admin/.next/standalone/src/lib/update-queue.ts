import { prisma } from './db';

/**
 * Stage 1: auto-update queue helpers.
 *
 * The `UpdateRun` table is a FIFO of update attempts. Producers:
 *   - `POST /api/github/webhook` (on a verified release / tag push)
 *   - `scripts/update-poll-fallback.ts` (nightly forced window + 60s poll)
 *   - manual UI button (future) with `source='manual'`
 *
 * Consumer: `scripts/update-worker.ts`, invoked by the `ff-admin-update.timer`
 * systemd unit every 60 seconds. It picks the oldest `queued` row, drives it
 * through `running` -> `succeeded`/`failed`/`rolled_back`, and writes status
 * transitions atomically so a crashed worker never leaves a row stuck in an
 * undefined state (status+started_at is enough to detect "in flight").
 *
 * No explicit locking: we rely on systemd's Type=oneshot so at most one
 * worker runs at a time. If we ever need multiple runners we'll migrate to
 * SKIP LOCKED.
 */

export type UpdateStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'rolled_back';

export type UpdateSource = 'webhook' | 'poll' | 'manual';

export interface HostReport {
  ok: string[]; // host IDs that self-updated successfully
  failed: { hostId: string; error: string }[];
}

export interface EnqueueInput {
  tag: string;
  source: UpdateSource;
}

/** Pick the oldest queued row, or null if the queue is empty. */
export async function nextPending() {
  return prisma.updateRun.findFirst({
    where: { status: 'queued' },
    orderBy: { created_at: 'asc' },
  });
}

/**
 * Insert a queued row. Idempotency: if another row with the same tag is
 * already queued or running, we skip — the worker will catch up naturally.
 * This keeps the webhook + 60s poll from stacking duplicates.
 */
export async function enqueue(input: EnqueueInput) {
  const existing = await prisma.updateRun.findFirst({
    where: {
      tag: input.tag,
      status: { in: ['queued', 'running'] },
    },
  });
  if (existing) return { created: false, run: existing };
  const run = await prisma.updateRun.create({
    data: { tag: input.tag, source: input.source, status: 'queued' },
  });
  return { created: true, run };
}

export async function markRunning(id: string) {
  return prisma.updateRun.update({
    where: { id },
    data: { status: 'running', started_at: new Date() },
  });
}

export async function markSucceeded(
  id: string,
  args: { previousTag?: string | null; hostReport?: HostReport }
) {
  return prisma.updateRun.update({
    where: { id },
    data: {
      status: 'succeeded',
      finished_at: new Date(),
      previous_tag: args.previousTag ?? null,
      host_report_json: args.hostReport
        ? (args.hostReport as unknown as object)
        : undefined,
    },
  });
}

export async function markFailed(
  id: string,
  args: { error: string; previousTag?: string | null }
) {
  return prisma.updateRun.update({
    where: { id },
    data: {
      status: 'failed',
      finished_at: new Date(),
      error: args.error.slice(0, 4000),
      previous_tag: args.previousTag ?? null,
    },
  });
}

export async function markRolledBack(
  id: string,
  args: { error: string; previousTag?: string | null }
) {
  return prisma.updateRun.update({
    where: { id },
    data: {
      status: 'rolled_back',
      finished_at: new Date(),
      rolled_back: true,
      error: args.error.slice(0, 4000),
      previous_tag: args.previousTag ?? null,
    },
  });
}

/**
 * Read recent update failures for the dashboard banner.
 * Window is caller-controlled; UpdateFailureBanner passes 24h.
 *
 * Suppression rules (applied in order):
 *   1. Hide failures for tags that ALSO recorded `update.succeeded` later
 *      (the retry won — the historical failure is noise).
 *   2. Hide failures for tags older than any successful update for a LATER
 *      tag. If admin is on v0.3.6, a v0.2.1 failure from two days ago is
 *      ancient history and doesn't need a red banner.
 *   3. v0.0.73 — also hide failures older than the latest **succeeded**
 *      `UpdateRun` row. The audit-event suppression in (2) only fires if
 *      `auditUpdateSucceeded` actually ran, but a worker that died in
 *      `host_rollout` (best-effort) could mark the run as succeeded yet
 *      skip the audit write on a transient DB hiccup. UpdateRun.status is
 *      the authoritative "did the worker finish?" signal — defaulting to
 *      it closes the gap where stale red banners haunted the dashboard.
 *
 * Absolute failures that are the CURRENT state of the system (the latest
 * UpdateRun is failed/rolled_back) survive and light the banner red.
 */
export async function recentFailures(sinceMs: number) {
  const since = new Date(Date.now() - sinceMs);
  const [failures, auditSuccesses, latestRunSuccess] = await Promise.all([
    prisma.auditEvent.findMany({
      where: {
        created_at: { gte: since },
        action: {
          in: ['update.failed', 'update.rolled_back', 'update.host_partial_failure'],
        },
      },
      orderBy: { created_at: 'desc' },
      take: 40,
    }),
    prisma.auditEvent.findMany({
      where: {
        created_at: { gte: since },
        action: 'update.succeeded',
      },
      select: { meta_json: true, created_at: true },
      orderBy: { created_at: 'desc' },
    }),
    prisma.updateRun.findFirst({
      where: { status: 'succeeded' },
      orderBy: { finished_at: 'desc' },
      select: { tag: true, finished_at: true },
    }),
  ]);
  const succeededTags = new Set(
    auditSuccesses
      .map((e) => (e.meta_json as { tag?: string } | null)?.tag)
      .filter((t): t is string => typeof t === 'string')
  );
  // Latest successful timestamp: anything that failed *before* this is
  // historical — a later release landed cleanly so the system has moved on.
  // Take the max of (latest update.succeeded audit, latest UpdateRun=succeeded
  // finished_at) so the rule fires even when the audit event was skipped.
  const auditTs = auditSuccesses[0]?.created_at?.getTime() ?? 0;
  const runTs = latestRunSuccess?.finished_at?.getTime() ?? 0;
  const latestSuccessAt = Math.max(auditTs, runTs);
  if (latestRunSuccess?.tag) succeededTags.add(latestRunSuccess.tag);
  return failures
    .filter((e) => {
      const tag = (e.meta_json as { tag?: string } | null)?.tag;
      if (tag && succeededTags.has(tag)) return false;
      if (latestSuccessAt > 0 && e.created_at.getTime() < latestSuccessAt) return false;
      return true;
    })
    .slice(0, 20);
}

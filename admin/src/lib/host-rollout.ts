import { prisma } from './db';
import { audit } from './audit';
import { resumeBootstrap } from './provisioner';
import { HOST_USABLE_WHERE } from './host-filter';
import type { HostReport } from './update-queue';

/**
 * Stage 1 host rollout — v0.0.98 redesign (Option B).
 *
 * Pre-v0.0.98 the rollout asked the host to `git fetch` from a "public" repo
 * URL. The repo was actually private + the host had no GH token, so every
 * release silently bricked the host (`update_failed` sticky status, sites
 * disappearing from the operator's UI). The bank-reviewed architecture in
 * CLAUDE.md says "no GitHub pull from the host" — we now match that.
 *
 * New flow per usable host (HostVM.bootstrap_state === 'ok'):
 *   1. Call provisioner.resumeBootstrap(hostId), which is the same code path
 *      the manual "Resume bootstrap" UI button calls:
 *        - SSH connect (F-01 strict host-key compare)
 *        - tar admin's local /opt/ff-admin → SCP → extract on host
 *        - run vms/bootstrap.sh (idempotent build + systemd restart)
 *        - write /etc/ff-host/expected-commit and pin HostVM.expected_commit
 *   2. resumeBootstrap drives HostVM.status itself (provisioning → active /
 *      error). On success the row is left at status='active' regardless of
 *      whatever update_failed state the previous run left behind, so the
 *      sites list / new-site form recover automatically.
 *   3. Per-host failure is NEVER fatal; we audit + flag and continue.
 *
 * Timeout: 240s per host. Tarball upload + idempotent rebuild dominates.
 */

export interface RolloutInput {
  /** Commit SHA (40-hex) that admin just moved to. Written to each host. */
  expectedCommit: string;
  /** Optional — the admin tag for audit/meta purposes. ALSO used as the git
   * ref to check out when a host is on a tarball layout and has to be
   * migrated to a git-backed /opt/ff-host-src in-place. */
  tag?: string;
}

// 240 s covers a ~30 MB tarball upload + idempotent bootstrap.sh rebuild on a
// modest VM. Exceeding this means something on the host is genuinely stuck;
// the per-host failure is reported and the next host in the loop still runs.
const PER_HOST_TIMEOUT_MS = 240_000;

export async function rolloutToHosts(input: RolloutInput): Promise<HostReport> {
  if (!/^[0-9a-f]{7,40}$/i.test(input.expectedCommit)) {
    throw new Error(
      `host-rollout: refusing to propagate malformed expectedCommit="${input.expectedCommit}"`
    );
  }
  const report: HostReport = { ok: [], failed: [] };
  // v0.0.98 — gate on bootstrap_state. We push to any host that finished
  // bootstrap, including ones marked `update_failed` from the old broken
  // git-pull path: those need this run to recover.
  const hosts = await prisma.hostVM.findMany({
    where: HOST_USABLE_WHERE,
    select: { id: true, label: true },
    orderBy: { created_at: 'asc' },
  });
  // Stage 3a (bug 2): zero-host fleets are a normal operational state (admin
  // VM freshly provisioned, no host registered yet). Emit an informational
  // audit event instead of leaving the caller to (mis)interpret an empty
  // report as a host_partial_failure and surface it on the dashboard banner.
  if (hosts.length === 0) {
    await audit({
      action: 'update.host_rollout_skipped',
      targetType: 'UpdateRun',
      meta: {
        reason: 'no_active_hosts',
        expected_commit: input.expectedCommit,
        tag: input.tag ?? null,
      },
    });
    return report;
  }
  for (const host of hosts) {
    try {
      await withTimeout(
        PER_HOST_TIMEOUT_MS,
        updateOneHost(host.id, input.expectedCommit, input.tag)
      );
      // Persist the new expected_commit on the row so admin's view stays
      // consistent with what the host will now enforce via F-04.
      await prisma.hostVM.update({
        where: { id: host.id },
        data: { expected_commit: input.expectedCommit },
      });
      report.ok.push(host.id);
    } catch (err) {
      const msg = formatError(err);
      report.failed.push({ hostId: host.id, error: msg });
      // Soft-flag so the dashboard can show "needs attention" without
      // taking the host fully offline (it's still serving traffic).
      try {
        await prisma.hostVM.update({
          where: { id: host.id },
          data: { status: 'update_failed' },
        });
      } catch {
        // If this write itself fails we've logged the primary error already.
      }
    }
  }
  return report;
}

async function updateOneHost(
  hostId: string,
  _expectedCommit: string,
  _tag: string | undefined
): Promise<void> {
  // v0.0.98 Option B — auto-update presses the same path as the manual
  // "Resume bootstrap" UI button. resumeBootstrap() handles every concern
  // we used to split across selfUpdate + ensureHostIsGitBacked + a write
  // to /etc/ff-host/expected-commit:
  //
  //   - SCP the new admin source to /opt/ff-host-src
  //   - run vms/bootstrap.sh (idempotent: build + systemd restart only on
  //     hosts that already finished initial provisioning)
  //   - write /etc/ff-host/expected-commit + pin HostVM.expected_commit
  //   - smoke-test /capabilities through the tunnel
  //   - flip HostVM.status back to 'active' on success (clearing any
  //     `update_failed` left over from the pre-v0.0.98 git-pull path)
  //
  // Caller still passes expectedCommit + tag for audit + parity with the
  // older signature, but we no longer hand-write those over SSH — the
  // tarball-host model never relied on git refs anyway. resumeBootstrap
  // resolves the SHA from the local source tree and pins it.
  await resumeBootstrap(hostId);
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 1000);
  try { return JSON.stringify(err).slice(0, 1000); } catch { return String(err).slice(0, 1000); }
}

function withTimeout<T>(ms: number, p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }).catch((e) => { clearTimeout(t); reject(e); });
  });
}

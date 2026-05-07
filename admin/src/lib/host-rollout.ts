import { prisma } from './db';
import { hostClient, HostApiError } from './host-client';
import { execOnHost } from './ssh';
import { audit } from './audit';
import type { HostReport } from './update-queue';

/**
 * Stage 1 host rollout.
 *
 * For each active host (HostVM.status === 'active'), we:
 *   1. Write the new admin tag's commit SHA to /etc/ff-host/expected-commit
 *      over SSH (0644). This is the F-04 gate that host-api /self-update
 *      enforces — without updating this file, the host refuses to update.
 *   2. Call hostClient.selfUpdate(hostId), which reaches host-api through
 *      the existing SSH tunnel at 127.0.0.1:<random>.
 *   3. Record ok / failed per host. Per-host failure is NEVER fatal; the
 *      admin has already moved to the new tag by this point, and the
 *      reconcile mode is "the failed host gets flagged and a human handles
 *      it". We also bump HostVM.status to 'update_failed' so the UI can
 *      surface it.
 *
 * Timeout: 120s per host via Promise.race. A runaway self-update is an
 * implementation bug we don't want to block the whole rollout on.
 */

export interface RolloutInput {
  /** Commit SHA (40-hex) that admin just moved to. Written to each host. */
  expectedCommit: string;
  /** Optional — the admin tag for audit/meta purposes. ALSO used as the git
   * ref to check out when a host is on a tarball layout and has to be
   * migrated to a git-backed /opt/ff-host-src in-place. */
  tag?: string;
}

const PER_HOST_TIMEOUT_MS = 120_000;

/**
 * Public monorepo URL. Hosts fetch from this; nothing sensitive in the URL.
 * Kept in sync with admin/install.sh's REPO_URL_PUBLIC and bootstrap.sh's
 * FF_REPO_URL default.
 */
const MONOREPO_URL =
  'https://github.com/antonorlov888/ff_webpage_constuctor_admin.git';

const HOST_REPO_DIR = '/opt/ff-host-src';

export async function rolloutToHosts(input: RolloutInput): Promise<HostReport> {
  if (!/^[0-9a-f]{7,40}$/i.test(input.expectedCommit)) {
    throw new Error(
      `host-rollout: refusing to propagate malformed expectedCommit="${input.expectedCommit}"`
    );
  }
  const report: HostReport = { ok: [], failed: [] };
  const hosts = await prisma.hostVM.findMany({
    where: { status: 'active' },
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
  expectedCommit: string,
  tag: string | undefined
): Promise<void> {
  // Step 0 (first-run idempotent): ensure /opt/ff-host-src is a git checkout.
  //
  // Production hosts are initially provisioned by the admin *uploading a
  // tarball* of the monorepo over SSH (see provisioner.ts). That process
  // deliberately does not carry a .git dir across, so every fresh host starts
  // out in "tarball layout". The host-api /self-update route (F-04) requires
  // a real git checkout to run `git fetch` + `git rev-parse HEAD`, and will
  // refuse with `error: "tarball_host"` if .git is missing.
  //
  // Rather than fall back to the Resume-provisioning path for every auto-
  // update, we convert the host to git-backed in place, once. Subsequent
  // rollouts short-circuit this step since .git is now present.
  //
  // Safety: we only ever run `git init` + `git fetch` + `git checkout -f
  // <sha>` against a URL we hardcode (MONOREPO_URL above) and a commit SHA
  // the admin has already asserted is hex. No user-controlled input lands in
  // the shell.
  await ensureHostIsGitBacked(hostId, expectedCommit, tag);

  // Step 1: write the expected commit over SSH. The sudo is because the file
  // is 0644 but /etc/ff-host/ is 0755 root:root.
  //
  // First-run behavior: on hosts that have never been pinned before,
  // /etc/ff-host/expected-commit is either missing or zero-byte. In both
  // cases this write succeeds the same way — install(1) creates the file
  // with the requested mode and owner.
  const cmd =
    `sudo -n install -m 0644 -o root -g root /dev/stdin /etc/ff-host/expected-commit <<'EOF'\n` +
    `${expectedCommit}\n` +
    `EOF\n`;
  const res = await execOnHost(hostId, cmd);
  if (res.code !== 0) {
    throw new Error(
      `failed to write /etc/ff-host/expected-commit: code=${res.code} stderr=${res.stderr.slice(0, 400)}`
    );
  }

  // Step 2: POST /self-update via tunnel + bearer. Host will fetch + verify
  // HEAD matches expected_commit before doing anything else (F-04).
  try {
    const r = await hostClient.selfUpdate(hostId);
    if (!r.ok) {
      throw new Error(
        `self-update refused: error=${r.error ?? 'unknown'} detail=${(r.detail ?? '').slice(0, 400)}`
      );
    }
  } catch (err) {
    if (err instanceof HostApiError) {
      // 409 from tarball_host is a known-and-handleable state — bubble it up
      // as a plain message so the admin UI sees a clear reason.
      throw new Error(`host-api ${err.endpoint}: ${err.status} ${err.body.slice(0, 400)}`);
    }
    throw err;
  }
}

/**
 * First-run tarball -> git migration for /opt/ff-host-src.
 *
 * Idempotent. Detects whether the host has a .git dir; if yes, returns
 * immediately. If no, performs a single-shot init + fetch + checkout against
 * the hard-coded public monorepo URL and the target SHA.
 *
 * We do the detection + migration in ONE SSH command so node-ssh's
 * per-command overhead doesn't stack 4+ roundtrips here. The shell logic is
 * strictly scoped to /opt/ff-host-src and exits non-zero on any sub-step
 * failure so the outer rolloutToHosts loop can report it cleanly.
 *
 * NOTE on `git fetch origin <sha>`: GitHub supports fetching an arbitrary
 * commit SHA by ID when `uploadpack.allowReachableSHA1InWant=true` is set
 * server-side (the default for public repos). We rely on that so we don't
 * have to enumerate tags. If the target SHA has been force-pushed out of
 * reachable history that step fails cleanly.
 */
async function ensureHostIsGitBacked(
  hostId: string,
  expectedCommit: string,
  tag: string | undefined
): Promise<void> {
  // Defensive: both values are placed inside single-quoted shell strings below.
  // expectedCommit is already validated as hex by rolloutToHosts. The tag, if
  // present, is only informational for the fetch — we still check out by SHA.
  if (!/^[0-9a-f]{7,40}$/i.test(expectedCommit)) {
    throw new Error(`ensureHostIsGitBacked: bad commit: ${expectedCommit}`);
  }
  const safeTag =
    tag && /^[A-Za-z0-9_.\-/]+$/.test(tag) ? tag : '';

  // Short-circuit check first — no sudo/network traffic on already-migrated
  // hosts. This happens every rollout after the first, so it's hot-path.
  const probe = await execOnHost(
    hostId,
    `test -d ${HOST_REPO_DIR}/.git && echo has_git || echo no_git`
  );
  if (probe.code !== 0) {
    throw new Error(
      `ensureHostIsGitBacked: probe failed: code=${probe.code} stderr=${probe.stderr.slice(0, 400)}`
    );
  }
  if (probe.stdout.trim() === 'has_git') return;

  // Migrate. We shell out as the SSH user (who has NOPASSWD sudo per
  // provisioning contract) and let sudo own the git operations because
  // /opt/ff-host-src is root-owned by default after the tarball extract.
  //
  // Sequence:
  //   1. cd into the repo dir (must already exist from bootstrap).
  //   2. `git init` — creates .git in-place, does NOT touch working tree.
  //   3. `git remote add origin <URL>` — if already set, ignore "exists".
  //   4. `git fetch --tags origin` — pull refs. If a tag was given, fetch
  //      that specifically so `git checkout <tag>` works even when HEAD is
  //      detached later. We fetch all tags regardless so future self-update
  //      runs (which also `git fetch`) see the same refs.
  //   5. `git fetch origin <sha>` — separate call; tolerates shallow/tag-less
  //      history. Failure here is informational only because step 4 should
  //      already have pulled the commit via its tag.
  //   6. `git checkout -f <sha>` — detached HEAD at the requested commit.
  //      The -f (force) matches the working tree to the commit regardless of
  //      any local edits the tarball extract may have introduced. Those local
  //      edits are irrelevant because the host-api will immediately rebuild.
  //
  // All steps run via `sudo -n` — we never prompt for a password. If NOPASSWD
  // isn't configured the command fails fast with a clear stderr.
  // host-api runs as the `ff-host` system user (see vms/systemd/
  // ff-host-api.service). For /self-update to be able to `git fetch` +
  // `git rev-parse HEAD` afterwards, the freshly-created .git dir must be
  // readable by ff-host. We init as root then hand the whole tree back to
  // ff-host:ff-host — matching what bootstrap.sh does at the end of
  // step_build.
  // Private repo → fetches need a token inlined into the URL. Admin already
  // has GITHUB_API_TOKEN in its env (used by update-worker for the same
  // reason). If set, inline it; otherwise fall back to the naked URL (works
  // only if the repo is public).
  const token = process.env.GITHUB_API_TOKEN ?? '';
  const authedRemote =
    token && MONOREPO_URL.startsWith('https://github.com/')
      ? MONOREPO_URL.replace(
          'https://github.com/',
          `https://x-access-token:${token}@github.com/`
        )
      : MONOREPO_URL;

  const script = [
    'set -e',
    // Pre-register the repo path as safe so `fatal: detected dubious ownership`
    // does not kill git the moment it sees HOST_REPO_DIR owned by ff-host
    // while we're running as root (or vice versa). Must be set before any
    // git command touches the dir.
    `sudo -n git config --system --add safe.directory ${HOST_REPO_DIR} || true`,
    `sudo -n git config --system --add safe.directory '*' || true`,
    `cd ${HOST_REPO_DIR}`,
    'sudo -n git init -q',
    `sudo -n git remote get-url origin >/dev/null 2>&1 || sudo -n git remote add origin '${authedRemote}'`,
    // Rewrite origin every migration so older partial installs get fixed.
    // Use the authed URL so subsequent host-api /self-update fetches have
    // credentials baked in.
    `sudo -n git remote set-url origin '${authedRemote}'`,
    'sudo -n git fetch --tags --quiet origin',
    safeTag
      ? `sudo -n git fetch --quiet origin 'refs/tags/${safeTag}' || true`
      : '# no tag provided; fetched branches+tags above',
    `sudo -n git fetch --quiet origin '${expectedCommit}' || true`,
    `sudo -n git checkout -f -q '${expectedCommit}'`,
    // Hand ownership of the repo (including the brand-new .git) to ff-host
    // so the host-api service can run git inside it as part of self-update.
    // chown is safe to run even if ownership is already correct.
    `sudo -n chown -R ff-host:ff-host ${HOST_REPO_DIR}/.git`,
    // Print the resolved HEAD so the admin log shows what we pinned to.
    'sudo -n git rev-parse HEAD',
  ].join('\n');

  const res = await execOnHost(hostId, script);
  if (res.code !== 0) {
    throw new Error(
      `tarball->git migration failed on host: code=${res.code} ` +
        `stderr=${res.stderr.slice(0, 600)} stdout=${res.stdout.slice(0, 200)}`
    );
  }
  // Confirm the commit we ended up at actually matches what we asked for.
  // git checkout above would have exited non-zero if the SHA didn't resolve,
  // but we double-check here because a silent mismatch would make the
  // subsequent /self-update fail noisily with commit_mismatch — better to
  // fail loud here.
  const head = res.stdout.trim().split('\n').pop() ?? '';
  if (!head.toLowerCase().startsWith(expectedCommit.toLowerCase())) {
    throw new Error(
      `tarball->git migration left HEAD=${head} != expected=${expectedCommit}`
    );
  }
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

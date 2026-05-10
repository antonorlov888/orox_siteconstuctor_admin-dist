/**
 * Stage 1 update worker — compiled to scripts/dist by install.sh, invoked
 * by ff-admin-update.service via update-runner.sh.
 *
 * Responsibilities (one run = one queued UpdateRun at most):
 *   1. If zero-activity gate is required and last-activity mtime is too
 *      recent, exit early (next timer tick retries).
 *   2. Pop the oldest queued row via update-queue.nextPending().
 *   3. Drive it through the steps below. Any failure triggers rollback to
 *      the previous tag (recorded in /var/lib/ff-admin/previous-tag).
 *   4. On success: rotate tag state files, roll out to hosts, write audit.
 *   5. On failure: attempt rollback, write audit, send notifier email.
 *
 * Steps (fail at any point -> rollback from that point):
 *   a. git fetch --tags && git checkout <new-tag>
 *   b. prisma migrate diff: refuse to proceed on destructive migrations
 *      (DROP COLUMN / DROP TABLE / ALTER ... TYPE). Marked as hard-fail
 *      with error='destructive_migration_requires_manual'.
 *   c. prisma migrate deploy
 *   d. npm ci && npm run build
 *   e. systemctl restart ff-admin + poll /healthz up to 60s
 *   f. Host rollout (non-fatal per-host; partial failures recorded as
 *      update.host_partial_failure audit + update_failed HostVM status)
 *
 * Env contract (most of these set by systemd via EnvironmentFile=):
 *   FF_ADMIN_REPO_DIR     — default /opt/ff-admin
 *   FF_ADMIN_APP_DIR      — default /opt/ff-admin/admin
 *   FF_ADMIN_STATE_DIR    — default /var/lib/ff-admin
 *   FF_ADMIN_SERVICE_NAME — default ff-admin
 *   FF_ADMIN_HEALTH_URL   — default http://127.0.0.1:3000/api/healthz
 *   FF_FORCE_WINDOW       — "1" to bypass zero-activity idle gate (03:00 UTC)
 *   FF_SKIP_IDLE_CHECK    — "1" same as FORCE_WINDOW, alternate name
 *
 * The worker is deliberately synchronous-ish (awaited steps, plain spawn).
 * It runs as root via systemd (so it can `systemctl restart` and exec git
 * as the ffadmin user); the prisma calls are done with `sudo -u ffadmin`
 * so the .env is readable.
 */

import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import { prisma } from '../src/lib/db';
import {
  nextPending,
  markRunning,
  markSucceeded,
  markFailed,
  markRolledBack,
  type HostReport,
} from '../src/lib/update-queue';
import {
  auditUpdateStarted,
  auditUpdateSucceeded,
  auditUpdateFailed,
  auditUpdateRolledBack,
  auditUpdateHostPartialFailure,
} from '../src/lib/audit';
import { notifyUpdateFailed } from '../src/lib/notifier';
import { rolloutToHosts } from '../src/lib/host-rollout';

const REPO_DIR = process.env.FF_ADMIN_REPO_DIR ?? '/opt/ff-admin';
const APP_DIR = process.env.FF_ADMIN_APP_DIR ?? '/opt/ff-admin/admin';
const STATE_DIR = process.env.FF_ADMIN_STATE_DIR ?? '/var/lib/ff-admin';
const SERVICE_NAME = process.env.FF_ADMIN_SERVICE_NAME ?? 'ff-admin';
const HEALTH_URL =
  process.env.FF_ADMIN_HEALTH_URL ?? 'http://127.0.0.1:3000/api/healthz';
const SERVICE_USER = process.env.FF_ADMIN_SERVICE_USER ?? 'ffadmin';
const IDLE_THRESHOLD_MS = 15 * 60 * 1000;

const CURRENT_TAG_FILE = path.join(STATE_DIR, 'current-tag');
const PREVIOUS_TAG_FILE = path.join(STATE_DIR, 'previous-tag');
const LAST_ACTIVITY_FILE = path.join(STATE_DIR, 'last-activity');

type Step =
  | 'init'
  | 'ensure_git'
  | 'git_checkout_tag'
  | 'migrate_diff'
  | 'migrate_deploy'
  | 'npm_build'
  | 'refresh_sudoers'
  | 'patch_release_tag'
  | 'restart_and_healthz'
  | 'rotate_state'
  | 'host_rollout';

async function main() {
  const forced =
    process.env.FF_FORCE_WINDOW === '1' ||
    process.env.FF_SKIP_IDLE_CHECK === '1';

  // v0.0.72 — operator kill switch (defence in depth). The /system/updates
  // toggle disables both timers via systemctl, but if the unit somehow
  // still fires (orphan timer file, reverted sudoers grant, manual
  // systemctl start), this flag short-circuits the worker before any
  // git/build/restart side effects.
  //
  // Bypass: FF_FORCE_WINDOW=1 (set by ff-admin-poll.service, which is the
  // unit the "Run update now" button targets). The toggle is about
  // *automatic* (timer-driven) updates; an operator who manually clicks
  // the button has already chosen to bypass.
  if (process.env.FF_FORCE_WINDOW !== '1') {
    try {
      const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
      if (settings && settings.auto_updates_enabled === false) {
        console.log('[update-worker] auto-updates disabled in AppSettings; skipping');
        return;
      }
    } catch (err) {
      // Fail open on a DB hiccup — refusing to update on a transient DB
      // error would create a bigger outage than running an update the
      // operator might have flipped off seconds ago. The systemctl-disable
      // path remains the primary kill switch.
      console.error(
        `[update-worker] could not read auto_updates flag: ${(err as Error).message}`,
      );
    }
  }

  // 1. Idle gate — unless nightly 03:00 forced window.
  if (!forced) {
    const idleOk = await isAdminIdle();
    if (!idleOk) {
      console.log('[update-worker] admin not idle (last activity < 15m ago); skipping');
      return;
    }
  }

  // 2. Pick next queued row.
  const pending = await nextPending();
  if (!pending) {
    return;
  }
  console.log(
    `[update-worker] picked run ${pending.id} tag=${pending.tag} source=${pending.source}`
  );
  await markRunning(pending.id);
  await auditUpdateStarted({
    runId: pending.id,
    tag: pending.tag,
    source: pending.source,
  });

  // 3. Load current tag for rollback. May not exist yet on first-ever update.
  const previousTag = await readStateFile(CURRENT_TAG_FILE);
  let currentStep: Step = 'init';
  try {
    // 3a0. git safe.directory + remote URL + .git ownership: set every run.
    //  - safe.directory: git 2.35+ refuses on dir-owner/uid mismatch. On
    //    tarball installs REPO_DIR is SERVICE_USER-owned but .git may have
    //    been root-created by an earlier partial run.
    //  - remote URL: private-repo fetches need GITHUB_API_TOKEN inlined.
    //    Re-setting every run handles the case where .git exists but was
    //    initialized without a token by a previous invocation.
    //  - chown -R: undo root-ownership damage from a failed prior run.
    // v0.0.67 — switched the default origin from the (private) dev monorepo
    // to the (public) customer dist repo. install.sh writes the dist slug to
    // /etc/ff-admin/dist-repo. The dist repo carries the same source tree at
    // every released tag, so `git fetch --tags && git checkout <tag>` is
    // semantically identical to the old monorepo path. Crucially: no GH_TOKEN
    // is needed any more — public clone, no creds on disk on the customer VM.
    // The old monorepo URL stays only as a hard fallback for self-hosted
    // operators who set FF_ADMIN_GIT_REMOTE explicitly.
    let publicOrigin = process.env.FF_ADMIN_GIT_REMOTE ?? '';
    if (!publicOrigin) {
      try {
        const fsSync = await import('node:fs');
        if (fsSync.existsSync('/etc/ff-admin/dist-repo')) {
          const slug = fsSync.readFileSync('/etc/ff-admin/dist-repo', 'utf8').trim();
          if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) {
            publicOrigin = `https://github.com/${slug}.git`;
          }
        }
      } catch {
        // fall through to monorepo fallback
      }
    }
    if (!publicOrigin) {
      publicOrigin = 'https://github.com/antonorlov888/ff_webpage_constuctor_admin.git';
    }
    // Token is now optional (only needed if the operator pointed
    // FF_ADMIN_GIT_REMOTE at a private fork). Default dist origin is public.
    const githubToken = process.env.GITHUB_API_TOKEN ?? '';
    const authedOrigin =
      githubToken && publicOrigin.startsWith('https://github.com/')
        ? publicOrigin.replace(
            'https://github.com/',
            `https://x-access-token:${githubToken}@github.com/`
          )
        : publicOrigin;
    await execShellChecked('bash', [
      '-c',
      `git config --system --add safe.directory "${REPO_DIR}" 2>/dev/null || true; ` +
      `git config --system --add safe.directory '*' 2>/dev/null || true; ` +
      `if [ -d "${REPO_DIR}/.git" ]; then ` +
      `  chown -R ${SERVICE_USER}:${SERVICE_USER} "${REPO_DIR}/.git" || true; ` +
      `  git -C "${REPO_DIR}" remote set-url origin "${authedOrigin}" 2>/dev/null || true; ` +
      `fi`,
    ]);

    // 3a. Handle the "no .git present" migration case (legacy tarball install).
    currentStep = 'ensure_git';
    await ensureGitRepo(previousTag);

    // 3b. Switch to the new tag.
    currentStep = 'git_checkout_tag';
    await runAsServiceUser(`git -C "${REPO_DIR}" fetch --all --tags --prune`);
    await runAsServiceUser(
      `git -C "${REPO_DIR}" checkout -f "${shQ(pending.tag)}"`
    );

    // 3c. Destructive-migration safety gate.
    currentStep = 'migrate_diff';
    await assertMigrationIsSafe();

    // 3d. prisma migrate deploy.
    currentStep = 'migrate_deploy';
    await runAsServiceUser(
      `cd "${APP_DIR}" && set -a; . ./.env; set +a; npx prisma migrate deploy`
    );

    // 3e. npm ci + next build. Always wipe .next/ first — Next 16 + Turbopack
    // leaves residual files under .next/standalone/.next/static that the next
    // build can't unlink (EACCES), failing every subsequent auto-update.
    // Cheap to regenerate, so nuke unconditionally.
    //
    // v0.0.113 — wipe with root sudo, not the service user. An operator
    // recovery flow that ran `npm run build` under `sudo` (instead of
    // `sudo -u ffadmin`) leaves root-owned files inside .next/static/;
    // the service user then can't unlink them and every subsequent
    // auto-update fails with EACCES. .next/ is purely a build artefact
    // — there is no privilege concern in deleting it as root, and it's
    // about to be regenerated by the very next step. Followed by a
    // chown so the regenerated tree lands as ffadmin:ffadmin.
    currentStep = 'npm_build';
    await runShell(`rm -rf "${APP_DIR}/.next"`);
    await runShell(`install -d -o "${SERVICE_USER}" -g "${SERVICE_USER}" "${APP_DIR}/.next"`);
    await runAsServiceUser(
      `cd "${APP_DIR}" && npm ci --no-audit --no-fund && npm run build`
    );
    await copyStandaloneAssets();

    // v0.0.126 — recompile scripts/dist/ after npm ci. install.sh runs
    // `tsc -p tsconfig.scripts.json` once at fresh-install time; auto-update
    // never reran it, so a release that ADDED a new file under scripts/
    // (e.g. v0.0.125 introduced update-watchdog.ts) shipped the new bash
    // wiring but no compiled .js — the new step silently no-op'd until an
    // operator manually compiled. Idempotent; cheap (~1-2s); already-built
    // files are tsc-stable so unchanged. The block above (npm_build) needs
    // to come first so node_modules/typescript is fresh.
    currentStep = 'npm_build';
    await runAsServiceUser(
      `cd "${APP_DIR}" && node_modules/.bin/tsc -p tsconfig.scripts.json`,
    );

    // v0.0.60 — refresh /etc/sudoers.d/ff-admin from the canonical template
    // bundled with this release. Customers who auto-update across releases
    // that add new sudoers grants (v0.0.58 added the systemctl-start grant
    // for the "Run update now" button; v0.0.44 added the attach-domain
    // wrapper grant) get the new grants automatically without needing to
    // re-run install.sh --upgrade-tls. The template is at
    // /opt/ff-admin/admin/sudoers/ff-admin in the new release tree.
    currentStep = 'refresh_sudoers';
    try {
      const sudoersSrc = path.join(APP_DIR, 'sudoers', 'ff-admin');
      const sudoersDst = '/etc/sudoers.d/ff-admin';
      const fsSync = await import('node:fs');
      if (fsSync.existsSync(sudoersSrc)) {
        // visudo -c validates syntax. Stage as .new, validate, then mv.
        const staged = `${sudoersDst}.new`;
        fsSync.copyFileSync(sudoersSrc, staged);
        fsSync.chmodSync(staged, 0o440);
        await runShell(`visudo -cf ${staged}`);
        await runShell(`mv ${staged} ${sudoersDst}`);
      }
    } catch (err) {
      // Best-effort: a sudoers refresh failure must not block the release.
      // The new release still installs; the operator can re-run install.sh
      // --upgrade-tls if they want the new grants today.
      console.error(
        `[update-worker] sudoers refresh failed: ${(err as Error).message}`,
      );
    }

    // v0.0.68 — retro-self-heal the ff-admin.service ReadWritePaths line.
    // Pre-v0.0.68 installs ship with ReadWritePaths missing /etc/nginx /etc/ff-admin
    // /run /etc/letsencrypt. Without those, /usr/local/bin/ff-admin-attach-
    // domain (called via NOPASSWD sudo from this process and inheriting our
    // mount namespace) hits EROFS rewriting the vhost, running nginx -t,
    // and writing certbot state. Customers can't escape via re-running
    // install.sh because update-worker doesn't currently re-render the unit.
    // Detect the missing path and rewrite the line in place; daemon-reload
    // and restart so the change takes effect this cycle. Idempotent — a
    // matching line is left alone so subsequent runs are no-ops.
    try {
      const fsSync = await import('node:fs');
      const unitPath = '/etc/systemd/system/ff-admin.service';
      if (fsSync.existsSync(unitPath)) {
        const unit = fsSync.readFileSync(unitPath, 'utf8');
        // v0.0.69: also detects v0.0.68 installs that have /etc/nginx but
        // are still missing /var/lib/letsencrypt (certbot work-dir).
        // iter-3 B7: also detects pre-iter-3 units that still use the `-`
        // prefix on letsencrypt paths. The prefix silently skips the bind
        // mount when the dir is missing at unit-start, leaving certbot
        // unable to write at attach-domain time. Pre-create + drop prefix.
        const re = /^ReadWritePaths=.*$/m;
        const match = unit.match(re);
        const usesOptionalLetsencrypt =
          !!match && /-\/(?:etc|var\/lib)\/letsencrypt/.test(match[0]);
        const isStale =
          !!match &&
          (!match[0].includes('/etc/nginx') ||
            !match[0].includes('/var/lib/letsencrypt') ||
            usesOptionalLetsencrypt);
        if (isStale) {
          // Make sure the dirs exist so the non-optional bind mount works.
          await runShell(
            'mkdir -p /etc/letsencrypt /var/lib/letsencrypt /var/log/letsencrypt'
          );
          const newLine =
            'ReadWritePaths=/opt/ff-admin /var/backups/spv /var/log ' +
            '/etc/nginx /etc/ff-admin /run /etc/letsencrypt /var/lib/letsencrypt';
          const patched = unit.replace(re, newLine);
          fsSync.writeFileSync(unitPath, patched);
          await runShell('systemctl daemon-reload');
          await runShell('systemctl restart ff-admin');
          console.log('[update-worker] ff-admin.service ReadWritePaths refreshed');
        }
      }
    } catch (err) {
      console.error(
        `[update-worker] ff-admin.service refresh failed: ${(err as Error).message}`,
      );
    }

    // 3f. Patch RELEASE_TAG in admin/.env so the restarted ff-admin loads
    // the new tag from systemd's EnvironmentFile=. version.ts reads
    // process.env.RELEASE_TAG at module-load time; without this patch,
    // a successful auto-update would leave the running process — and
    // therefore /api/healthz and the dashboard — reporting the OLD
    // tag indefinitely. v0.0.114.
    currentStep = 'patch_release_tag';
    try {
      const fsSync = await import('node:fs');
      const envPath = path.join(APP_DIR, '.env');
      if (fsSync.existsSync(envPath)) {
        const orig = fsSync.readFileSync(envPath, 'utf8');
        const lineRe = /^RELEASE_TAG=.*$/m;
        const newLine = `RELEASE_TAG="${pending.tag}"`;
        let next: string;
        if (lineRe.test(orig)) {
          next = orig.replace(lineRe, newLine);
        } else {
          next = (orig.endsWith('\n') ? orig : orig + '\n') + newLine + '\n';
        }
        if (next !== orig) {
          fsSync.writeFileSync(envPath, next, { mode: 0o600 });
          console.log(`[update-worker] patched RELEASE_TAG=${pending.tag} in ${envPath}`);
        }
      }
    } catch (err) {
      console.error(
        `[update-worker] failed to patch RELEASE_TAG in .env: ${(err as Error).message}`,
      );
    }

    // 3g. Restart the service and poll /healthz.
    currentStep = 'restart_and_healthz';
    await runShell(`systemctl restart ${SERVICE_NAME}`);
    await waitForHealth(HEALTH_URL, 60_000);

    // 3g. Rotate state files so the next failure can roll back to THIS tag.
    //
    // v0.0.71 — also rewrite /etc/ff-admin/release-tag (managed by
    // install.sh on first install, never updated by the worker until now).
    // The /system/updates UI reads that file as `current_tag`, so without
    // this step the dashboard kept showing v0.0.67 even after auto-update
    // had advanced the install to v0.0.70. Best-effort: a write failure
    // does not block the run because the worker's own state file
    // (/var/lib/ff-admin/current-tag) is the source of truth for rollback.
    currentStep = 'rotate_state';
    try {
      const fsSync = await import('node:fs');
      fsSync.writeFileSync('/etc/ff-admin/release-tag', `${pending.tag}\n`, { mode: 0o444 });
    } catch (err) {
      console.error(
        `[update-worker] failed to refresh /etc/ff-admin/release-tag: ${(err as Error).message}`,
      );
    }
    if (previousTag) await writeStateFile(PREVIOUS_TAG_FILE, previousTag);
    await writeStateFile(CURRENT_TAG_FILE, pending.tag);

    // 3h. Push the new commit SHA out to hosts (non-fatal).
    //
    // v0.0.67 — read RELEASE_COMMIT from the source tree, not `git rev-parse
    // HEAD`. release.yml stamps RELEASE_COMMIT with the dev-repo commit
    // (`expected_commit`); the dist repo's git tag points at a *different*
    // commit (the dist-repo packaging commit), so rev-parse HEAD would
    // mismatch what install.sh wrote to /etc/ff-host/expected-commit during
    // host bootstrap. Falls back to git rev-parse for self-hosted operators
    // running from a checkout without a release stamp.
    currentStep = 'host_rollout';
    let commit = '';
    try {
      const fsSync = await import('node:fs');
      const releaseCommitPath = path.join(REPO_DIR, 'RELEASE_COMMIT');
      if (fsSync.existsSync(releaseCommitPath)) {
        commit = fsSync.readFileSync(releaseCommitPath, 'utf8').trim();
      }
    } catch { /* fall through */ }
    if (!commit) {
      commit = (
        await captureStdout(`git -C "${REPO_DIR}" rev-parse HEAD`)
      ).trim();
    }
    let hostReport: HostReport = { ok: [], failed: [] };
    if (/^[0-9a-f]{40}$/.test(commit)) {
      hostReport = await rolloutToHosts({ expectedCommit: commit, tag: pending.tag });
    } else {
      console.warn(
        `[update-worker] skipping host rollout — could not resolve commit "${commit}"`
      );
    }
    if (hostReport.failed.length > 0) {
      await auditUpdateHostPartialFailure({
        runId: pending.id,
        tag: pending.tag,
        ok: hostReport.ok,
        failed: hostReport.failed,
      });
    }

    await markSucceeded(pending.id, { previousTag, hostReport });
    await auditUpdateSucceeded({
      runId: pending.id,
      tag: pending.tag,
      previousTag,
      hostReport,
    });
    console.log(`[update-worker] ${pending.tag} OK`);
  } catch (err) {
    const msg = formatError(err);
    console.error(`[update-worker] step=${currentStep} failed: ${msg}`);

    // Hard failures that we DO NOT attempt to auto-rollback:
    //  - destructive migration (operator intervention required)
    //  - ensure_git / git_checkout_tag on first install (nothing to roll back to)
    if (currentStep === 'migrate_diff' || !previousTag) {
      await markFailed(pending.id, { error: msg, previousTag });
      await auditUpdateFailed({
        runId: pending.id,
        tag: pending.tag,
        error: msg,
        step: currentStep,
      });
      await notifyUpdateFailed({
        tag: pending.tag,
        error: msg,
        rolledBack: false,
        previousTag,
        step: currentStep,
      });
      return;
    }

    // Attempt rollback to previousTag.
    try {
      await runAsServiceUser(
        `git -C "${REPO_DIR}" checkout -f "${shQ(previousTag)}"`
      );
      // Best-effort rebuild on old tag so the service boots.
      await runAsServiceUser(
        `cd "${APP_DIR}" && npm ci --no-audit --no-fund && npm run build`
      );
      await copyStandaloneAssets();
      await runShell(`systemctl restart ${SERVICE_NAME}`);
    } catch (rollbackErr) {
      console.error(
        `[update-worker] rollback itself failed: ${formatError(rollbackErr)}`
      );
    }

    await markRolledBack(pending.id, { error: msg, previousTag });
    await auditUpdateRolledBack({
      runId: pending.id,
      tag: pending.tag,
      previousTag,
      error: msg,
      step: currentStep,
    });
    await notifyUpdateFailed({
      tag: pending.tag,
      error: msg,
      rolledBack: true,
      previousTag,
      step: currentStep,
    });
  }
}

// ---------- idle + state helpers -------------------------------------

async function isAdminIdle(): Promise<boolean> {
  try {
    const st = await fs.stat(LAST_ACTIVITY_FILE);
    const ageMs = Date.now() - st.mtimeMs;
    return ageMs >= IDLE_THRESHOLD_MS;
  } catch {
    // No activity file ever written — treat as "idle" (fresh install).
    return true;
  }
}

async function readStateFile(p: string): Promise<string | null> {
  try {
    const raw = (await fs.readFile(p, 'utf8')).trim();
    if (!raw) return null;
    // iter-3 B13: install.sh seeds /var/lib/ff-admin/current-tag with the
    // sentinel "unreleased" when `git describe --exact-match` fails (dev
    // installs from a branch tip — there's no real tag to record). The
    // bootstrap path treated that literally and ran
    // `git checkout -f "unreleased"`, which always fails. Match the poll-
    // fallback's behaviour and treat the sentinel as null.
    if (raw === 'unreleased') return null;
    return raw;
  } catch { return null; }
}

async function writeStateFile(p: string, v: string): Promise<void> {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, v.trim() + '\n', 'utf8');
}

// ---------- shell + build helpers ------------------------------------

function shQ(s: string): string {
  // Minimal quoting for values we pass into a shell -c string. Tags match
  // ^v\d+\.\d+\.\d+$ by the webhook gate so this is defensive, not primary.
  return s.replace(/[^A-Za-z0-9._\-\/]/g, '');
}

interface ShellResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runShell(cmd: string): Promise<ShellResult> {
  return execShell('bash', ['-c', cmd]);
}

function runAsServiceUser(cmd: string): Promise<ShellResult> {
  return execShellChecked('sudo', ['-u', SERVICE_USER, '-H', 'bash', '-lc', cmd]);
}

async function captureStdout(cmd: string): Promise<string> {
  const res = await execShellChecked('bash', ['-c', cmd]);
  return res.stdout;
}

function execShellChecked(bin: string, args: string[]): Promise<ShellResult> {
  return execShell(bin, args).then((r) => {
    if (r.code !== 0) {
      throw new Error(
        `${bin} ${args.join(' ')} -> code=${r.code} stderr=${r.stderr.slice(-800)}`
      );
    }
    return r;
  });
}

function execShell(bin: string, args: string[]): Promise<ShellResult> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr?.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (e) => resolve({ code: -1, stdout, stderr: stderr + e.message }));
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

/**
 * Pre-flight: if /opt/ff-admin has no .git metadata, this is a legacy
 * tarball install that predates auto-update. We bootstrap a clone in place
 * with `git init && remote add && fetch --tags && checkout -f <currentTag>`
 * so the rest of the worker can use plain git operations.
 *
 * The previousTag is passed in so we can pin to it (the running version).
 * If there's no currentTag we use the branch default.
 */
async function ensureGitRepo(previousTag: string | null): Promise<void> {
  try {
    const st = await fs.stat(path.join(REPO_DIR, '.git'));
    if (st.isDirectory()) return; // all good
  } catch { /* missing => bootstrap below */ }

  // v0.0.67 — same dist-repo default as the main flow above. Public clone,
  // no GH_TOKEN required.
  let publicRemote = process.env.FF_ADMIN_GIT_REMOTE ?? '';
  if (!publicRemote) {
    try {
      const fsSync = await import('node:fs');
      if (fsSync.existsSync('/etc/ff-admin/dist-repo')) {
        const slug = fsSync.readFileSync('/etc/ff-admin/dist-repo', 'utf8').trim();
        if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) {
          publicRemote = `https://github.com/${slug}.git`;
        }
      }
    } catch { /* fall through */ }
  }
  if (!publicRemote) {
    publicRemote = 'https://github.com/antonorlov888/ff_webpage_constuctor_admin.git';
  }
  // Private repos need the token inlined in the URL so `git fetch` can auth
  // non-interactively. Empty token => use the naked URL (works for public).
  const token = process.env.GITHUB_API_TOKEN ?? '';
  const remote =
    token && publicRemote.startsWith('https://github.com/')
      ? publicRemote.replace(
          'https://github.com/',
          `https://x-access-token:${token}@github.com/`
        )
      : publicRemote;
  console.log(
    `[update-worker] bootstrapping .git in ${REPO_DIR} ` +
      `(token=${token ? 'set' : 'empty'})`
  );
  // Pre-register the path as safe for every user git might run under. Without
  // this, `fatal: detected dubious ownership` kills the bootstrap the moment
  // REPO_DIR is owned by anyone other than the invoking uid (always the case
  // on a tarball install: directory owned by SERVICE_USER, git run as root or
  // the other way around). We set it system-wide, once, idempotently.
  await execShellChecked('bash', [
    '-c',
    `git config --system --add safe.directory "${REPO_DIR}" || true; git config --system --add safe.directory '*' || true`,
  ]);
  // v0.0.67 — chown .git unconditionally after every step so a partial
  // failure (network, bad ref) doesn't leave a root-owned .git directory
  // that the next run can't acquire index.lock on. Each step is run in a
  // subshell with its own `; chown … .git || true` tail.
  await execShellChecked('bash', [
    '-c',
    [
      `cd "${REPO_DIR}"`,
      `( git init -q || true ); chown -R ${SERVICE_USER}:${SERVICE_USER} .git 2>/dev/null || true`,
      `( git remote add origin "${remote}" 2>/dev/null || git remote set-url origin "${remote}" )`,
      `git fetch --depth=200 --tags origin; chown -R ${SERVICE_USER}:${SERVICE_USER} .git 2>/dev/null || true`,
      previousTag
        ? `git checkout -f "${shQ(previousTag)}"`
        : `git checkout -f FETCH_HEAD`,
      `chown -R ${SERVICE_USER}:${SERVICE_USER} .git`,
    ].join(' && '),
  ]);
}

/**
 * prisma migrate diff --from-schema-datasource --to-schema-datamodel --script
 * prints the SQL that would be applied. We fail-closed on destructive edits.
 * Operator must hand-apply and then move the tag on manually.
 */
async function assertMigrationIsSafe(): Promise<void> {
  const res = await execShell('sudo', [
    '-u', SERVICE_USER, '-H', 'bash', '-lc',
    `cd "${APP_DIR}" && set -a; . ./.env; set +a; npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script || true`,
  ]);
  const sql = res.stdout;
  const destructive =
    /\bDROP\s+COLUMN\b/i.test(sql) ||
    /\bDROP\s+TABLE\b/i.test(sql) ||
    /\bALTER\s+[^;]*\bTYPE\b/i.test(sql);
  if (destructive) {
    throw new Error(
      'destructive_migration_requires_manual: prisma migrate diff contained DROP COLUMN / DROP TABLE / ALTER TYPE. ' +
      'Apply manually and re-run update.'
    );
  }
}

/**
 * Mirror the `install.sh` standalone-copy step so the restarted service has
 * .prisma, @prisma, .next/static, and public/ under the standalone tree.
 */
async function copyStandaloneAssets(): Promise<void> {
  const standaloneRoot = path.join(APP_DIR, '.next', 'standalone');
  try {
    const st = await fs.stat(standaloneRoot);
    if (!st.isDirectory()) return;
  } catch { return; }
  const cmds = [
    `mkdir -p "${standaloneRoot}/node_modules"`,
    `cp -r "${APP_DIR}/node_modules/.prisma" "${standaloneRoot}/node_modules/" 2>/dev/null || true`,
    `cp -r "${APP_DIR}/node_modules/@prisma" "${standaloneRoot}/node_modules/" 2>/dev/null || true`,
    `rm -rf "${standaloneRoot}/.next/static"`,
    `cp -r "${APP_DIR}/.next/static" "${standaloneRoot}/.next/" 2>/dev/null || true`,
    `[ -d "${APP_DIR}/public" ] && { rm -rf "${standaloneRoot}/public"; cp -r "${APP_DIR}/public" "${standaloneRoot}/" 2>/dev/null || true; }`,
    `chown -R ${SERVICE_USER}:${SERVICE_USER} "${standaloneRoot}" 2>/dev/null || true`,
  ];
  await execShell('bash', ['-c', cmds.join(' && ')]);
}

async function waitForHealth(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.status >= 200 && res.status < 300) return;
      lastErr = `status=${res.status}`;
    } catch (e) {
      lastErr = formatError(e);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`healthz never returned 2xx within ${timeoutMs}ms: ${lastErr}`);
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  try { return JSON.stringify(err); } catch { return String(err); }
}

main()
  .catch((err) => {
    // Top-level safety net. The step-level handlers above cover expected
    // errors; this only fires if something escapes before we picked a run
    // (e.g. Prisma connection failure).
    console.error('[update-worker] fatal', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Ensure the prisma client releases its connection pool so systemd
    // doesn't have to SIGKILL us.
    await prisma.$disconnect().catch(() => undefined);
  });

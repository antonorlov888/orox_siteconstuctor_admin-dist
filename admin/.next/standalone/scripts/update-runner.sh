#!/usr/bin/env bash
# Stage 1 auto-update runner entrypoint.
#
# Invoked every FF_POLL_INTERVAL_SECONDS by ff-admin-update.timer (and
# by ff-admin-poll.timer during the nightly 03:00 UTC forced window with
# FF_FORCE_WINDOW=1 in the env).
#
# We keep this tiny — all the real logic is in scripts/update-worker.ts,
# compiled to scripts/dist/ at install time so we don't pay a ts-node
# startup cost on every timer tick. A missing compiled file aborts loudly
# rather than silently running an older worker.
#
# The runner (and therefore the worker process) MUST run as root:
#   - `systemctl restart ff-admin` requires privilege
#   - writing /etc/ff-host/expected-commit on hosts over SSH uses `sudo -n`
#   - git + npm + prisma are still run as the service user (ffadmin) via
#     `sudo -u` inside the worker itself — see update-worker.ts.
#
# Exit codes:
#   0   nothing to do / success
#   1   worker exited non-zero (systemd logs the status)

set -euo pipefail

APP_DIR="${FF_ADMIN_APP_DIR:-/opt/ff-admin/admin}"
STATE_DIR="${FF_ADMIN_STATE_DIR:-/var/lib/ff-admin}"
WORKER_JS="$APP_DIR/scripts/dist/scripts/update-worker.js"

if [[ ! -f "$WORKER_JS" ]]; then
  # v0.0.112 — defense in depth. A re-install or rsync that wiped
  # scripts/dist used to leave the auto-update flow silently broken
  # (poll service crashes on every tick → no UpdateRun row → /system/
  # updates UI looks frozen). Try to recompile in place before bailing.
  echo "[update-runner] $WORKER_JS missing — attempting on-demand tsc rebuild" >&2
  if [[ -f "$APP_DIR/tsconfig.scripts.json" ]] && [[ -x "$APP_DIR/node_modules/.bin/tsc" ]]; then
    SERVICE_USER="${FF_SERVICE_USER:-ffadmin}"
    if sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && node_modules/.bin/tsc -p tsconfig.scripts.json" >&2; then
      echo "[update-runner] tsc rebuild succeeded" >&2
    else
      echo "[update-runner] tsc rebuild failed; bailing" >&2
      exit 1
    fi
  else
    echo "[update-runner] tsconfig.scripts.json or local tsc binary missing — cannot self-heal" >&2
    exit 1
  fi
  if [[ ! -f "$WORKER_JS" ]]; then
    echo "[update-runner] $WORKER_JS still missing after tsc; bailing" >&2
    exit 1
  fi
fi

if [[ $EUID -ne 0 ]]; then
  echo "[update-runner] refusing to run as non-root; systemd unit must have User=root" >&2
  exit 1
fi

cd "$APP_DIR"

# iter-3 B13 (defense in depth): scrub the "unreleased" sentinel from
# /var/lib/ff-admin/current-tag BEFORE invoking the worker. Pre-v0.0.92
# install.sh seeded that literal when `git describe --exact-match` failed
# at install time. The worker's bootstrap path then ran
# `git checkout -f "unreleased"` and crashed on every tick — blocking
# the admin from ever auto-updating past the buggy build. v0.0.92 fixed
# this in update-worker.ts, but a VM stuck at the broken worker can't
# pull v0.0.92 until the loop is broken. Doing the sanitize at the bash
# layer here means even an old worker JS recovers as soon as this
# update-runner.sh lands. Idempotent: a healthy current-tag is left
# untouched. Disable with FF_DISABLE_TAG_SANITIZE=1.
TAG_FILE=/var/lib/ff-admin/current-tag
if [[ "${FF_DISABLE_TAG_SANITIZE:-0}" != "1" ]] && [[ -f "$TAG_FILE" ]]; then
  CUR=$(tr -d '[:space:]' < "$TAG_FILE" 2>/dev/null || true)
  if [[ "$CUR" == "unreleased" ]]; then
    echo "[update-runner] scrubbing 'unreleased' sentinel from $TAG_FILE (B13 self-heal)"
    : > "$TAG_FILE"
    chown ffadmin:ffadmin "$TAG_FILE" 2>/dev/null || true
    chmod 0640 "$TAG_FILE" 2>/dev/null || true
  fi
fi

# B7 retro-self-heal for legacy installs. Pre-v0.0.6X install.sh wrote
#   ReadWritePaths=... -/etc/letsencrypt -/var/lib/letsencrypt
# The leading `-` made systemd silently SKIP the bind-mount when the dir
# was missing at unit-start. Result: certbot run from inside ff-admin's
# namespace fails with `[Errno 30] Read-only file system`, blocking
# "Attach domain → HTTPS" forever. Current install.sh drops the `-`,
# but VMs already provisioned never re-render the unit file.
#
# Fix: write a systemd drop-in that re-lists the same paths WITHOUT the
# prefix, so systemd hard-binds them RW. Idempotent — only writes when
# missing or when the on-disk content drifts. Disable with
# FF_DISABLE_LE_RW_HEAL=1.
DROP_DIR=/etc/systemd/system/ff-admin.service.d
DROP_FILE=$DROP_DIR/letsencrypt-rw.conf
DROP_CONTENT='[Service]
# Auto-written by update-runner.sh (B7 retro-heal).
# Re-lists letsencrypt paths without the `-` prefix used by legacy
# installs, ensuring systemd hard-binds them RW so certbot can run
# from inside the ff-admin namespace.
ReadWritePaths=/etc/letsencrypt /var/lib/letsencrypt /var/log/letsencrypt
'
if [[ "${FF_DISABLE_LE_RW_HEAL:-0}" != "1" ]]; then
  mkdir -p /etc/letsencrypt /var/lib/letsencrypt /var/log/letsencrypt
  mkdir -p "$DROP_DIR"
  if [[ ! -f "$DROP_FILE" ]] || ! diff -q <(printf '%s' "$DROP_CONTENT") "$DROP_FILE" >/dev/null 2>&1; then
    echo "[update-runner] writing $DROP_FILE (B7 retro-heal)"
    printf '%s' "$DROP_CONTENT" > "$DROP_FILE"
    chmod 0644 "$DROP_FILE"
    systemctl daemon-reload || true
    # Don't restart ff-admin from inside its own update tick — systemd
    # picks up the new ReadWritePaths the next time the unit starts
    # (worker may end with a restart for a release rollout). The drop-in
    # alone unblocks future restarts; admins who need certbot RIGHT NOW
    # can `sudo systemctl restart ff-admin`.
  fi
fi

# Load admin .env so DATABASE_URL, SMTP_*, FF_* vars are exported for node.
# The file is 0600 owned by ffadmin — root can still read it.
set -a
# shellcheck disable=SC1091
. ./.env
set +a

# v0.0.124 — self-heal a missing Prisma client BEFORE invoking the worker.
# The worker imports @prisma/client at module load. A previous mid-flight
# crash (or any release that re-runs `npm ci` without running prisma
# generate) can leave node_modules/.prisma/client/default.js missing —
# the worker then dies on every tick with MODULE_NOT_FOUND, which means
# it can't even mark its own UpdateRun row as failed, blocking every
# subsequent update. Cheap to regenerate (~700ms); idempotent.
# Disable with FF_DISABLE_PRISMA_HEAL=1.
PRISMA_DEFAULT="$APP_DIR/node_modules/@prisma/client/default.js"
PRISMA_GENERATED="$APP_DIR/node_modules/.prisma/client/default.js"
if [[ "${FF_DISABLE_PRISMA_HEAL:-0}" != "1" ]] \
   && [[ -f "$PRISMA_DEFAULT" ]] \
   && [[ ! -f "$PRISMA_GENERATED" ]]; then
  echo "[update-runner] regenerating missing Prisma client (self-heal)" >&2
  SERVICE_USER="${FF_SERVICE_USER:-ffadmin}"
  if sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && npx prisma generate" >&2; then
    echo "[update-runner] Prisma client regenerated" >&2
  else
    echo "[update-runner] prisma generate failed; worker will likely crash but continuing" >&2
  fi
fi

# v0.0.130 — scripts/dist staleness heal. The worker's own npm_build step
# was supposed to rebuild scripts/dist after every release, but doing it
# in the worker is chicken-and-egg: the OLD worker JS runs the update,
# and the OLD worker may not have the tsc step at all. Sites stayed
# pinned to v0.0.125's host-client.js for three releases (the v0.0.128
# hardcore-audit caught this: /host-visitors-summary 404'd because the
# compiled host-client.js didn't have the getVisitorSummary method).
#
# Move the recompile to the shell layer where it always runs, regardless
# of which worker JS happens to be on disk. Compare the newest .ts
# under scripts/ + src/lib/ against the newest .js under scripts/dist/
# and rebuild if the sources are newer. ~1–2s on healthy systems.
# Disable with FF_DISABLE_SCRIPTS_REBUILD=1.
if [[ "${FF_DISABLE_SCRIPTS_REBUILD:-0}" != "1" ]] \
   && [[ -f "$APP_DIR/tsconfig.scripts.json" ]] \
   && [[ -x "$APP_DIR/node_modules/.bin/tsc" ]]; then
  newest_src=$(find "$APP_DIR/scripts" "$APP_DIR/src/lib" -name '*.ts' -type f -printf '%T@\n' 2>/dev/null | sort -nr | head -1)
  newest_dist=$(find "$APP_DIR/scripts/dist" -name '*.js' -type f -printf '%T@\n' 2>/dev/null | sort -nr | head -1)
  if [[ -n "$newest_src" ]] && \
     { [[ -z "$newest_dist" ]] || (( $(echo "$newest_src > $newest_dist" | bc -l 2>/dev/null || echo 0) == 1 )); }; then
    echo "[update-runner] scripts/dist stale (newest .ts > newest .js); rebuilding" >&2
    SERVICE_USER="${FF_SERVICE_USER:-ffadmin}"
    if sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && node_modules/.bin/tsc -p tsconfig.scripts.json" >&2; then
      echo "[update-runner] scripts/dist rebuilt" >&2
    else
      echo "[update-runner] tsc rebuild failed; old compiled scripts kept in place" >&2
    fi
  fi
fi

# v0.0.125 — auto-update watchdog. Runs BEFORE the worker. Heals failure
# modes that have shipped to customers and silently wedged the loop:
#   - UpdateRun stuck in 'running' for >15 min (worker crash mid-flow)
#   - RELEASE_TAG in .env drifted from current-tag file (live x-build-tag
#     stuck on the previous release)
#   - GITHUB_API_TOKEN returning 401/403 (token revoked/expired — without
#     it the poll-fallback can't see new releases)
# All checks are idempotent; healthy systems print nothing. The watchdog
# never blocks the worker — it exits 0 even on its own internal errors.
# Disable with FF_DISABLE_WATCHDOG=1.
WATCHDOG_JS="$APP_DIR/scripts/dist/scripts/update-watchdog.js"
if [[ "${FF_DISABLE_WATCHDOG:-0}" != "1" ]] && [[ -f "$WATCHDOG_JS" ]]; then
  watchdog_out=$(node "$WATCHDOG_JS" 2>&1 || true)
  if [[ -n "$watchdog_out" ]]; then
    printf '%s\n' "$watchdog_out"
  fi
  # If the watchdog flagged a release-tag drift, restart ff-admin so the
  # patched RELEASE_TAG takes effect. Cheap (<5s) and only happens when
  # something actually drifted.
  if [[ -f "$STATE_DIR/watchdog-flags/release_tag_drift_healed" ]]; then
    rm -f "$STATE_DIR/watchdog-flags/release_tag_drift_healed"
    echo "[update-runner] watchdog patched RELEASE_TAG; restarting ff-admin"
    systemctl restart ff-admin || true
  fi
fi

# v0.0.56 — run the update worker first, then the one-shot auto-heal
# that backfills default-site for any active host with exactly one
# site whose /etc/ff-host/default-site is empty. Closes the recurring
# "site reachable at /<slug>/ but not at /" customer report by
# self-recovering on the next auto-update tick after v0.0.56 lands.
# The auto-heal is idempotent — healthy hosts are no-ops; multi-site
# hosts are skipped (operator must choose via "Set as default").
# Disable with FF_DISABLE_AUTOHEAL=1 in admin/.env.
node "$WORKER_JS"
worker_rc=$?

AUTOHEAL_JS="$APP_DIR/scripts/dist/scripts/auto-heal-defaults.js"
if [[ -f "$AUTOHEAL_JS" ]]; then
  # Best-effort: a failure here must not propagate. The worker already
  # did the real release-rollout work and ff-admin is up.
  node "$AUTOHEAL_JS" || true
else
  echo "[update-runner] $AUTOHEAL_JS not present (pre-v0.0.56 build) — skipping autoheal." >&2
fi

exit "$worker_rc"

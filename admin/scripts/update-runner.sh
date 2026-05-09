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
WORKER_JS="$APP_DIR/scripts/dist/scripts/update-worker.js"

if [[ ! -f "$WORKER_JS" ]]; then
  echo "[update-runner] missing $WORKER_JS — rebuild admin (scripts/dist not compiled)" >&2
  exit 1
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

# Load admin .env so DATABASE_URL, SMTP_*, FF_* vars are exported for node.
# The file is 0600 owned by ffadmin — root can still read it.
set -a
# shellcheck disable=SC1091
. ./.env
set +a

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

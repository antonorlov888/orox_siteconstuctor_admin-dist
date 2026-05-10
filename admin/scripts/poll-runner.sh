#!/usr/bin/env bash
# v0.0.112 — wraps update-poll-fallback.js with the same self-heal
# pattern used by update-runner.sh. The poll fallback step (enqueue
# UpdateRun if a newer release exists) ran via a raw `node …
# scripts/dist/scripts/update-poll-fallback.js` ExecStart in
# ff-admin-poll.service. When scripts/dist was missing — typically
# after a re-install or rsync that wiped the compiled tree — the unit
# crashed with MODULE_NOT_FOUND on every fire and the operator-facing
# /system/updates UI never saw an active_run row, leaving the page
# silent on Update click. This wrapper recompiles on demand before
# exec'ing node, so the broken-loop self-heals.

set -euo pipefail

APP_DIR="${FF_ADMIN_APP_DIR:-/opt/ff-admin/admin}"
SERVICE_USER="${FF_SERVICE_USER:-ffadmin}"
TARGET_JS="$APP_DIR/scripts/dist/scripts/update-poll-fallback.js"

if [[ ! -f "$TARGET_JS" ]]; then
  echo "[poll-runner] $TARGET_JS missing — attempting on-demand tsc rebuild" >&2
  if [[ -f "$APP_DIR/tsconfig.scripts.json" ]] && [[ -x "$APP_DIR/node_modules/.bin/tsc" ]]; then
    if sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && node_modules/.bin/tsc -p tsconfig.scripts.json" >&2; then
      echo "[poll-runner] tsc rebuild succeeded" >&2
    else
      echo "[poll-runner] tsc rebuild failed; bailing" >&2
      exit 1
    fi
  else
    echo "[poll-runner] tsconfig.scripts.json or local tsc binary missing — cannot self-heal" >&2
    exit 1
  fi
  if [[ ! -f "$TARGET_JS" ]]; then
    echo "[poll-runner] $TARGET_JS still missing after tsc; bailing" >&2
    exit 1
  fi
fi

cd "$APP_DIR"
# Load admin .env so DATABASE_URL etc. are exported for the node process.
set -a
# shellcheck disable=SC1091
. ./.env
set +a

exec node "$TARGET_JS"

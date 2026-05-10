#!/usr/bin/env bash
# Updates an already-installed admin from the latest git ref.
# Run on the admin VM after pushing changes to the repo.
#
# Usage:
#   sudo bash /opt/ff-admin/admin/scripts/update-admin.sh [branch]
#   # or from anywhere the repo is checked out:
#   sudo FF_APP_DIR=/opt/ff-admin/admin bash scripts/update-admin.sh monorepo
#
# Default branch: whatever the repo is already on.

set -euo pipefail

INSTALL_DIR="${FF_INSTALL_DIR:-/opt/ff-admin}"
APP_DIR="${FF_APP_DIR:-$INSTALL_DIR/admin}"
SERVICE_USER="${FF_SERVICE_USER:-ffadmin}"
SERVICE_NAME="${FF_SERVICE_NAME:-ff-admin}"
BRANCH=""
TAG=""
FROM_DIST_TAG=""
NO_PULL=0

# Parse args:
#   <branch>            first positional arg, switches to that branch (legacy mode)
#   --tag vX.Y.Z        checkout a specific tag in existing git checkout
#                       (Stage 1 auto-update via webhook)
#   --from-dist vX.Y.Z  download SIGNED TARBALL of that tag from the dist repo
#                       (customer production path — no GitHub creds needed on
#                       the admin VM, source verified via minisign)
#   --no-pull           skip the git/download step entirely (rsync'd files)
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-pull) NO_PULL=1; shift ;;
    --tag)
      TAG="${2:-}"
      if [[ -z "$TAG" ]]; then echo "--tag requires a value" >&2; exit 2; fi
      shift 2
      ;;
    --tag=*) TAG="${1#--tag=}"; shift ;;
    --from-dist)
      FROM_DIST_TAG="${2:-}"
      if [[ -z "$FROM_DIST_TAG" ]]; then echo "--from-dist requires a value" >&2; exit 2; fi
      shift 2
      ;;
    --from-dist=*) FROM_DIST_TAG="${1#--from-dist=}"; shift ;;
    -*) echo "unknown flag: $1"; exit 2 ;;
    *) BRANCH="$1"; shift ;;
  esac
done

if [[ -n "$TAG" && -n "$BRANCH" ]]; then
  echo "cannot combine --tag with a positional branch argument" >&2
  exit 2
fi
if [[ -n "$FROM_DIST_TAG" && ( -n "$TAG" || -n "$BRANCH" ) ]]; then
  echo "--from-dist cannot be combined with --tag or a branch" >&2
  exit 2
fi
for t in "$TAG" "$FROM_DIST_TAG"; do
  if [[ -n "$t" && ! "$t" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "tag must look like v1.2.3 (got: $t)" >&2
    exit 2
  fi
done

log() { echo "[update] $*"; }

if [[ $EUID -ne 0 ]]; then
  echo "run as root (sudo)"
  exit 1
fi

# Fall back to the flat layout that older installs used, for backwards-compat.
if [[ ! -d "$APP_DIR" && -d "$INSTALL_DIR" && -f "$INSTALL_DIR/package.json" ]]; then
  APP_DIR="$INSTALL_DIR"
fi

if [[ ! -f "$APP_DIR/package.json" ]]; then
  echo "no admin app at $APP_DIR — aborting"
  exit 1
fi

# Public monorepo URL — used when converting an initial tarball install to a
# git-backed checkout on the first auto-update. Kept in sync with
# install.sh:REPO_URL_PUBLIC and lib/host-rollout.ts:MONOREPO_URL.
REPO_URL_PUBLIC="https://github.com/antonorlov888/ff_webpage_constuctor_admin.git"

# ----- Signed-tarball update path --------------------------------------------
# When invoked with --from-dist vX.Y.Z, download the signed tarball from the
# customer-facing dist repo, verify minisign signature using the public key
# install.sh wrote to /etc/ff-admin/minisign.pub, and extract atomically over
# $INSTALL_DIR while preserving .env and .installed. This path does NOT use
# git — customer VMs have no GitHub creds and don't need any.
update_from_dist_tarball() {
  local tag="$1"
  local pub_key_file="/etc/ff-admin/minisign.pub"
  local dist_repo_file="/etc/ff-admin/dist-repo"
  if [[ ! -f "$pub_key_file" ]]; then
    echo "[update] /etc/ff-admin/minisign.pub missing — install.sh never populated it. Reinstall." >&2
    exit 1
  fi
  local dist_repo
  if [[ -f "$dist_repo_file" ]]; then
    dist_repo=$(tr -d '\n' < "$dist_repo_file")
  fi
  if [[ -z "${dist_repo:-}" ]]; then
    echo "[update] /etc/ff-admin/dist-repo missing — install.sh never populated it. Reinstall." >&2
    exit 1
  fi

  if ! command -v minisign >/dev/null 2>&1; then
    log "installing minisign"
    DEBIAN_FRONTEND=noninteractive apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y minisign
  fi

  local tmp
  tmp=$(mktemp -d)
  trap "rm -rf '$tmp'" EXIT
  local url="https://github.com/${dist_repo}/releases/download/${tag}/ff-admin-${tag}.tar.gz"
  log "downloading ${tag} from ${dist_repo}"
  curl -fsSL --retry 3 --max-time 600 -o "$tmp/src.tar.gz"        "$url"
  curl -fsSL --retry 3 --max-time 60  -o "$tmp/src.tar.gz.minisig" "${url}.minisig"

  log "verifying minisign signature"
  local pubkey
  pubkey=$(tr -d '\n' < "$pub_key_file")
  if ! minisign -V -P "$pubkey" -m "$tmp/src.tar.gz" -x "$tmp/src.tar.gz.minisig"; then
    echo "[update] minisign verification FAILED — refusing to install." >&2
    exit 1
  fi
  log "signature ok"

  log "extracting tarball"
  tar -C "$tmp" -xzf "$tmp/src.tar.gz"
  # Swap new source over INSTALL_DIR preserving the pieces that don't live in
  # the repo: .env (local secrets) and .installed (idempotency marker).
  # rsync --delete removes files that were deleted between releases — we
  # explicitly EXCLUDE .env and .installed from the delete so they survive.
  rsync -a --delete \
        --exclude='.env' \
        --exclude='.installed' \
        --exclude='node_modules' \
        "$tmp/ff-admin-${tag}/" "$INSTALL_DIR/"
  chown -R "$SERVICE_USER:$SERVICE_USER" "$INSTALL_DIR"

  # Update the on-disk release stamps. The admin's self-update flow checks
  # these to assert what it just installed matches what was commanded.
  if [[ -f "$INSTALL_DIR/RELEASE_COMMIT" ]]; then
    install -m 0444 "$INSTALL_DIR/RELEASE_COMMIT" /etc/ff-admin/release-commit
  fi
  install -m 0444 /dev/stdin /etc/ff-admin/release-tag <<<"$tag"
  log "tarball update applied"
}

# Signed-tarball path takes precedence if the operator asked for it. This is
# the customer production flow: no git, no GitHub creds, minisign-verified.
if [[ -n "$FROM_DIST_TAG" ]]; then
  update_from_dist_tarball "$FROM_DIST_TAG"
  # Skip the git migration / pull block below — we just wrote a clean source
  # tree into $INSTALL_DIR. Jump straight to the npm/build portion by setting
  # NO_PULL=1 so the git paths below all no-op.
  NO_PULL=1
fi

# One-time tarball -> git migration.
#
# Older admin installs (and the initial manual bootstrap path) deliver the
# admin source via rsync/tarball — no .git metadata. That's fine for a one-off
# install, but Stage 1 auto-update uses `git fetch` / `git checkout <tag>` to
# move the admin between releases. Without .git the update-worker would have
# no way to advance this VM to the next release without a human over SSH.
#
# So: on the first auto-update run where INSTALL_DIR is a tarball layout AND
# we haven't been told --no-pull, we `git init` in place, add the public
# origin, and `git fetch` tags. The existing working tree is left alone; the
# subsequent checkout logic further down handles moving HEAD to the target
# branch/tag.
#
# Idempotent — if .git already exists, or if --no-pull was given, we skip.
if [[ $NO_PULL -eq 0 && ! -d "$INSTALL_DIR/.git" && -f "$INSTALL_DIR/package.json" ]]; then
  log "tarball layout detected at $INSTALL_DIR — converting to git-backed in place"
  # safe.directory for both root (outer shell) and the service user (which
  # owns the tree). Without it git refuses to operate on a directory owned
  # by a different uid.
  git config --global --add safe.directory "$INSTALL_DIR" || true
  sudo -u "$SERVICE_USER" -H git config --global --add safe.directory "$INSTALL_DIR" || true
  if sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" init -q \
     && sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" remote add origin "$REPO_URL_PUBLIC" 2>/dev/null \
     ; then
    # Ensure origin URL is current even if remote add said "already exists".
    sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" remote set-url origin "$REPO_URL_PUBLIC" || true
    if sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" fetch --tags origin 2>/dev/null; then
      log "git init + fetch ok; handing off to standard pull path"
    else
      # Fetch failed — leave .git in place so a subsequent run with network
      # can retry. Warn rather than fail: the existing working tree is still
      # a usable install.
      log "warning: git fetch failed after git init — auto-update will be half-initialized until retry"
    fi
  else
    log "warning: git init failed — continuing without tarball->git migration"
  fi
fi

# If the install dir is a git checkout and we're allowed to pull, do so. The
# pull is best-effort: a failure (e.g. no creds on a private repo) is not fatal
# — files may have arrived via rsync from a dev machine.
if [[ $NO_PULL -eq 1 ]]; then
  log "--no-pull given, skipping git fetch"
elif [[ -d "$INSTALL_DIR/.git" ]]; then
  log "git fetch + checkout in $INSTALL_DIR (best-effort)"
  git config --global --add safe.directory "$INSTALL_DIR" || true
  sudo -u "$SERVICE_USER" -H git config --global --add safe.directory "$INSTALL_DIR" || true
  if [[ -n "$TAG" ]]; then
    # --tag mode: fetch ALL tags and hard-checkout the named tag. Reset to
    # the tag's commit so the working tree matches exactly. Fatal on failure
    # because --tag is explicit operator intent, not a best-effort pull.
    log "fetching tags for --tag $TAG"
    sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" fetch --tags origin
    log "checking out tag $TAG"
    sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" checkout -f "$TAG"
  else
    # Branch mode (legacy behaviour).
    if ! sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" fetch --depth=1 origin "${BRANCH:-HEAD}" 2>/dev/null; then
      log "git fetch failed (no creds?) — proceeding with local tree"
    else
      if [[ -n "$BRANCH" ]]; then
        sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" checkout "$BRANCH" || true
      fi
      local_branch=$(git -C "$INSTALL_DIR" rev-parse --abbrev-ref HEAD 2>/dev/null || echo HEAD)
      sudo -u "$SERVICE_USER" -H git -C "$INSTALL_DIR" reset --hard "origin/${BRANCH:-$local_branch}" || true
    fi
  fi
else
  log "no .git at $INSTALL_DIR — skipping pull (copy files yourself)"
fi

log "npm ci"
sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && npm ci --no-audit --no-fund"

log "prisma generate (engine .so must exist before build)"
sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && set -a; . ./.env; set +a; npx prisma generate"

log "next build"
sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && npm run build"

# v0.0.112 — compile admin/scripts/ → admin/scripts/dist/. The systemd
# units ff-admin-poll.service + ff-admin-update.service exec
# scripts/dist/scripts/{update-poll-fallback,update-worker}.js, so a
# missing or stale dist makes both crash with MODULE_NOT_FOUND. Pre-fix
# this only happened in install.sh's first-run path; an update that
# rsync'd new sources over the existing tree wiped the previously-
# compiled .js files and the auto-update flow stopped firing — the
# /system/updates UI then sat silent on Update click because no
# UpdateRun row was ever created.
log "compile scripts/ to scripts/dist/"
sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && node_modules/.bin/tsc -p tsconfig.scripts.json"
if [[ ! -f "$APP_DIR/scripts/dist/scripts/update-worker.js" ]]; then
  log "ERROR: scripts/dist/scripts/update-worker.js missing after tsc; auto-update will fail until this is resolved"
fi

# v0.0.112 — refresh the auto-update systemd units. Pre-fix the units
# were only re-installed by install.sh's first-run path; an update that
# changed unit content (e.g. the new poll-runner.sh ExecStart in
# v0.0.112) needed the operator to re-run install.sh manually before
# the new unit could take effect. Now: every update-admin.sh keeps
# /etc/systemd/system/ff-admin-{update,poll}.{service,timer} in sync
# with the canonical files in admin/systemd/ so the auto-update
# infrastructure never drifts behind the rest of the build.
units_src="$APP_DIR/systemd"
if [[ -d "$units_src" ]]; then
  log "refresh ff-admin-{update,poll}.{service,timer} systemd units"
  for u in ff-admin-update.service ff-admin-update.timer ff-admin-poll.service ff-admin-poll.timer; do
    if [[ -f "$units_src/$u" ]]; then
      install -m 0644 -o root -g root "$units_src/$u" "/etc/systemd/system/$u"
    fi
  done
  systemctl daemon-reload
  systemctl enable --now ff-admin-update.timer ff-admin-poll.timer 2>/dev/null || true
else
  log "warning: $units_src missing — not refreshing systemd units"
fi

# v0.0.114 — refresh the attach-domain wrapper. Pre-fix it was only
# (re)installed by install.sh's --upgrade-tls path; an update that
# changed the wrapper's nginx-rewrite block (e.g. adding the
# error_page maintenance handler) needed the operator to re-run
# install.sh manually before the new wrapper could take effect.
attach_src="$APP_DIR/scripts/ff-admin-attach-domain"
if [[ -f "$attach_src" ]]; then
  install -m 0755 -o root -g root "$attach_src" /usr/local/bin/ff-admin-attach-domain
  log "refreshed /usr/local/bin/ff-admin-attach-domain from canonical script"
else
  log "warning: $attach_src missing — not refreshing /usr/local/bin/ff-admin-attach-domain"
fi

# v0.0.114 — install / refresh the static maintenance.html nginx serves
# as the error_page handler while ff-admin restarts. Pre-fix the
# operator's browser saw a raw nginx 502 / "Internal Server Error"
# during the 2-30s restart window; now nginx returns the polling
# maintenance page and bounces the user back to their original URL
# as soon as ff-admin answers /api/healthz again.
maint_src="$APP_DIR/nginx/maintenance.html"
if [[ -f "$maint_src" ]]; then
  install -d -m 0755 /var/www/ff-admin-static
  install -m 0644 "$maint_src" /var/www/ff-admin-static/maintenance.html
  log "refreshed /var/www/ff-admin-static/maintenance.html"
else
  log "warning: $maint_src missing — operator will see a raw nginx 502 during ff-admin restart"
fi

# Next's output:'standalone' copies a minimal server bundle but NOT:
#   - the generated Prisma client / engines
#   - .next/static/ (JS/CSS chunks)
#   - public/ (static assets)
# Without these, the running server 500s on client chunk fetches and fails
# any Prisma query. Copy them all over.
standalone_root="$APP_DIR/.next/standalone"
standalone_nm="$standalone_root/node_modules"
if [[ -d "$standalone_root" ]]; then
  log "copy prisma client + engines into standalone"
  mkdir -p "$standalone_nm"
  cp -r "$APP_DIR/node_modules/.prisma" "$standalone_nm/" 2>/dev/null || true
  cp -r "$APP_DIR/node_modules/@prisma" "$standalone_nm/" 2>/dev/null || true

  log "copy .next/static into standalone (chunks)"
  rm -rf "$standalone_root/.next/static"
  cp -r "$APP_DIR/.next/static" "$standalone_root/.next/" 2>/dev/null || true

  log "copy public/ into standalone (static assets)"
  if [[ -d "$APP_DIR/public" ]]; then
    rm -rf "$standalone_root/public"
    cp -r "$APP_DIR/public" "$standalone_root/" 2>/dev/null || true
  fi

  chown -R "$SERVICE_USER:$SERVICE_USER" "$standalone_root" 2>/dev/null || true
fi

log "prisma migrate deploy"
sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && set -a; . ./.env; set +a; npx prisma migrate deploy"

# v0.0.110 — refresh /etc/sudoers.d/ff-admin from the canonical template on
# every update.  Pre-fix the canonical refresh only happened inside
# update-worker.ts (auto-update path).  When that worker hung or crashed
# (which has happened), customer admin VMs ended up with a stale sudoers
# file that did not list new commands the route layer wanted to run —
# notably `systemctl start --no-block ff-admin-poll.service`, which is
# precisely what the /system/updates "Run update now" button invokes.
# Result: the button reported "Could not start ff-admin-poll.service"
# every time the operator clicked it, because sudo demanded a password
# (argv mismatch).  Refreshing here means a manual update-admin.sh run
# is enough to recover, and any future update that ships a new sudoers
# rule lands without the operator having to re-run install.sh.
sudoers_template="$APP_DIR/sudoers/ff-admin"
if [[ -f "$sudoers_template" ]]; then
  sudoers_dst="/etc/sudoers.d/ff-admin"
  cp "$sudoers_template" "$sudoers_dst.new"
  chmod 0440 "$sudoers_dst.new"
  if visudo -cf "$sudoers_dst.new" >/dev/null 2>&1; then
    mv "$sudoers_dst.new" "$sudoers_dst"
    log "refreshed $sudoers_dst from canonical template"
  else
    rm -f "$sudoers_dst.new"
    log "WARNING: visudo rejected refreshed sudoers; left $sudoers_dst untouched"
  fi
else
  log "warning: $sudoers_template missing — not refreshing /etc/sudoers.d/ff-admin"
fi

log "restart $SERVICE_NAME"
systemctl restart "$SERVICE_NAME"
sleep 2
systemctl is-active "$SERVICE_NAME" && log "service is active"

log "done"

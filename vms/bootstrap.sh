#!/usr/bin/env bash
# bootstrap.sh — idempotent setup of the SPV host-VM runtime.
# Safe to re-run. Writes JSON status lines to /var/log/ff-bootstrap.json per step.
#
# Monorepo layout (ff_webpage_constuctor_admin):
#   /opt/ff-host-src/                       ← full repo checkout
#     admin/                                ← admin Next.js app (not used on the host)
#     shared/                               ← canonical schema
#     vms/                                  ← host runtime sources
#       bootstrap.sh  ← this script
#       host-api/     ← fastify service (built to host-api/dist/)
#       renderer/     ← renderer CLI (built to renderer/dist/)
#       nginx/        ← nginx.conf + site.conf.template
#       systemd/      ← ff-host-api.service unit
#
# Required env (supply via SSH, e.g. ssh -o SendEnv=API_TOKEN ...):
#   API_TOKEN   — bearer token the admin orchestrator will present. Only written on first run.
#
# Optional env:
#   ADMIN_EMAIL              — certbot registration email (default: admin@example.com)
#   MONOREPO_CLONE_URL       — full https clone URL (may embed a PAT)
#   MONOREPO_CLONE_URL_FILE  — file on disk containing the clone URL; bootstrap reads + unlinks
#   MONOREPO_REF             — git ref to check out (default: main)
#   FF_REPO_URL / FF_REPO_REF — legacy aliases still honored
#
# Usage:
#   sudo API_TOKEN=... MONOREPO_CLONE_URL=https://<token>@github.com/... bash bootstrap.sh
#   sudo API_TOKEN=... MONOREPO_CLONE_URL_FILE=/tmp/url bash bootstrap.sh

set -euo pipefail

# v0.0.54 — silence the perl/apt locale warnings that pepper every install
# log on minimal Ubuntu cloud images:
#   perl: warning: Setting locale failed.
#   locale: Cannot set LC_CTYPE to default locale: No such file or directory
# These are cosmetic but they bury real error messages in install logs.
# Forcing C.UTF-8 (always present on Ubuntu 22.04+) means apt-get's perl
# postinst scripts find a working locale and stop complaining. We also
# pin DEBIAN_FRONTEND so dpkg-reconfigure doesn't try to open dialog.
export LC_ALL=C.UTF-8 LANG=C.UTF-8 DEBIAN_FRONTEND=noninteractive

# Resolve repo location and ref. The admin provisioner may have pre-cloned the
# repo (typical path: /opt/ff-host-src) before exec'ing this script; in that
# case we just update it.
FF_REPO_DIR=${FF_REPO_DIR:-/opt/ff-host-src}
# Accept a positional override for the clone URL as well.
if [ -z "${MONOREPO_CLONE_URL:-}" ] && [ -n "${1:-}" ]; then
  MONOREPO_CLONE_URL="$1"
fi
# Load clone URL from a file if one was handed to us; unlink immediately so the
# token doesn't outlive bootstrap.
if [ -z "${MONOREPO_CLONE_URL:-}" ] && [ -n "${MONOREPO_CLONE_URL_FILE:-}" ] && [ -r "${MONOREPO_CLONE_URL_FILE}" ]; then
  MONOREPO_CLONE_URL=$(cat "${MONOREPO_CLONE_URL_FILE}")
  rm -f "${MONOREPO_CLONE_URL_FILE}" || true
fi
FF_REPO_URL=${MONOREPO_CLONE_URL:-${FF_REPO_URL:-https://github.com/antonorlov888/ff_webpage_constuctor_admin.git}}
FF_REPO_REF=${MONOREPO_REF:-${FF_REPO_REF:-main}}
FF_USER=${FF_USER:-ff-host}
FF_ETC=/etc/ff-host
FF_BEARER=$FF_ETC/bearer
FF_ENV=$FF_ETC/env
FF_LOG=/var/log/ff-bootstrap.json
FF_SITES_DIR=/var/sites
FF_WWW_DIR=/var/www
FF_SHARED_PDFJS=/var/sites/_shared/pdf-viewer

# v0.0.27 — refuse the no-op default `admin@example.com`. certbot mails
# expiry warnings to this address; if it's the placeholder, those warnings
# go nowhere and a customer learns about an expired cert from their end-user.
# Operators MUST supply a real address. install-admin.sh derives it from
# --domain when none is set.
#
# v0.0.63 — fall back to /etc/ff-host/env on re-runs. The first bootstrap
# invocation (createHost from admin) always sets ADMIN_EMAIL via SSH env.
# Subsequent re-runs (setHostDefaultSite, manual operator re-execution,
# auto-heal) didn't pass it, so bootstrap exited at line 75 and the
# step_nginx_ip_fallback regen that "Make default" depends on never ran.
# Customer symptom: site at <domain>/<slug>/ but not at <domain>/, even
# after clicking "Set as default" — the "5-layer fix" reports v0.0.39+.
# /etc/ff-host/env is written by step_env on first run, so reading it
# here closes the loop without changing the wire contract for new installs.
ADMIN_EMAIL=${ADMIN_EMAIL:-}
if [ -z "$ADMIN_EMAIL" ] && [ -r /etc/ff-host/env ]; then
  ADMIN_EMAIL=$(awk -F= '/^ADMIN_EMAIL=/{print $2}' /etc/ff-host/env | head -n1 | tr -d '"' || true)
fi
if [ -z "$ADMIN_EMAIL" ] || [ "$ADMIN_EMAIL" = "admin@example.com" ]; then
  echo "[bootstrap] ADMIN_EMAIL must be a real address (got: '${ADMIN_EMAIL:-empty}'). Pass via env on the SSH session — install-admin.sh sets it from --domain by default." >&2
  exit 2
fi
API_TOKEN=${API_TOKEN:-}
# v0.0.59 — license_id beacon. Admin forwards FF_LICENSE_ID via SSH env.
# Empty / unset is fine: heartbeat script becomes a no-op until a future
# bootstrap re-run sets it. Only the license_id (not the JWT) is stored —
# the JWT itself never leaves the admin VM.
FF_LICENSE_ID=${FF_LICENSE_ID:-}
# Optional override for the heartbeat receiver URL. Defaults to the WECO
# licensor endpoint inside the script. Set to empty + FF_HEARTBEAT=off to
# disable for air-gap installs (Enterprise-tier opt-out, EULA §6.2).
FF_HEARTBEAT=${FF_HEARTBEAT:-on}
FF_HEARTBEAT_ENDPOINT=${FF_HEARTBEAT_ENDPOINT:-}

mkdir -p "$(dirname "$FF_LOG")"
# v0.0.74 — truncate on every bootstrap run rather than appending. The admin
# expects to read this file to know what just happened; appending across
# runs concatenated JSONL such that JSON.parse(raw) failed (BUG-BOOT-4).
# Operators who need a multi-run history can journalctl -u ff-host-api or
# read /var/log/ff-host-audit.jsonl which IS append-only by design.
: > "$FF_LOG"
chmod 0640 "$FF_LOG" || true

step() {
  local name="$1" status="$2" detail="${3:-}"
  # JSONL: one object per line. No secrets allowed in 'detail'.
  local ts
  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  printf '{"ts":"%s","step":"%s","status":"%s","detail":%s}\n' \
    "$ts" "$name" "$status" "$(jq -Rn --arg s "$detail" '$s' 2>/dev/null || printf '"%s"' "${detail//\"/\\\"}")" \
    >> "$FF_LOG"
  printf '[%s] %s: %s %s\n' "$ts" "$name" "$status" "$detail" >&2
}

need_root() {
  if [ "$(id -u)" -ne 0 ]; then
    echo "bootstrap.sh must be run as root (use sudo)" >&2
    exit 1
  fi
}

step_apt_install() {
  # v0.0.77 — imagemagick is added so /pdf-page can compose per-viewer
  # watermarks via `convert`. We accept either imagemagick (Ubuntu 22.04) or
  # imagemagick-6.q16 (Ubuntu 24.04 transitive); dpkg -s checks the meta-pkg.
  if dpkg -s curl git jq nginx certbot python3-certbot-nginx poppler-utils imagemagick >/dev/null 2>&1; then
    step apt_install skipped "already installed"
    return
  fi
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl git jq nginx certbot python3-certbot-nginx ca-certificates gnupg poppler-utils imagemagick
  step apt_install ok "apt deps installed"
}

step_nodejs() {
  if command -v node >/dev/null 2>&1; then
    local v
    v=$(node -v | sed 's/v//' | cut -d. -f1)
    if [ "${v:-0}" -ge 20 ]; then
      step nodejs skipped "node $(node -v) already present"
      return
    fi
  fi
  # NodeSource 20.x — v0.0.25 hardening: fetch the installer, verify GPG-
  # signed APT key, and use NodeSource's signed apt repo. We REFUSE the
  # naive `curl | bash` pattern (re-audit critical #6).
  #
  # Operators with a stricter outbound policy can pre-populate
  # /etc/apt/sources.list.d/nodesource.list and /usr/share/keyrings/nodesource.gpg
  # via their internal mirror, then `apt-get install nodejs` here without
  # any HTTPS to deb.nodesource.com (true air-gap).
  if [ ! -f /usr/share/keyrings/nodesource.gpg ]; then
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
      | gpg --dearmor --batch --yes -o /usr/share/keyrings/nodesource.gpg
  fi
  if [ ! -f /etc/apt/sources.list.d/nodesource.list ]; then
    echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_20.x nodistro main" \
      > /etc/apt/sources.list.d/nodesource.list
  fi
  apt-get update -qq
  apt-get install -y -qq nodejs
  step nodejs ok "installed $(node -v) via NodeSource signed apt repo"
}

step_timesyncd() {
  if ! systemctl is-enabled systemd-timesyncd >/dev/null 2>&1; then
    systemctl enable systemd-timesyncd || true
  fi
  systemctl start systemd-timesyncd || true
  if systemctl is-active systemd-timesyncd >/dev/null 2>&1; then
    step timesyncd ok "active"
  else
    step timesyncd warn "not active"
  fi
}

step_user() {
  if id "$FF_USER" >/dev/null 2>&1; then
    step user skipped "$FF_USER exists"
    return
  fi
  useradd --system --home-dir /var/lib/ff-host --create-home --shell /usr/sbin/nologin "$FF_USER"
  step user ok "created $FF_USER"
}

step_dirs() {
  mkdir -p "$FF_ETC" "$FF_SITES_DIR" "$FF_WWW_DIR" "$FF_SHARED_PDFJS" /var/www/_acme /etc/nginx/sites-enabled
  # v0.0.6: systemd unit binds /var/lib/letsencrypt and /var/log/letsencrypt
  # via ReadWritePaths= for per-domain certbot to write cert material.
  # Missing paths cause status=226/NAMESPACE on every ff-host-api start,
  # burying the service in a restart loop before healthz ever answers.
  # Pre-create them here (certbot also creates on first run, but only
  # AFTER the service is reachable — chicken-and-egg).
  mkdir -p /var/lib/letsencrypt /var/log/letsencrypt /etc/letsencrypt
  chmod 0750 "$FF_ETC"
  chown root:"$FF_USER" "$FF_ETC" 2>/dev/null || true
  chown -R "$FF_USER":"$FF_USER" "$FF_SITES_DIR" "$FF_WWW_DIR" 2>/dev/null || true
  touch /var/log/ff-host-audit.jsonl
  # v0.0.41: chown/chmod must tolerate `chattr +a` already being set from a
  # prior bootstrap run. Without `|| true`, every re-run of bootstrap.sh
  # (e.g. setHostDefaultSite, "Resume bootstrap", auto-default-on-first-site)
  # exits here under `set -e`, leaving step_nginx_ip_fallback un-run and the
  # default-site change silently unapplied. The file's owner+mode have not
  # changed since first bootstrap so failing here is a no-op anyway.
  chown "$FF_USER":"$FF_USER" /var/log/ff-host-audit.jsonl 2>/dev/null || true
  chmod 0640 /var/log/ff-host-audit.jsonl 2>/dev/null || true

  # v0.0.111 — combo visitor analytics log. NOT chattr +a (this is operator
  # stats, not compliance evidence) and NOT chained. host-api appends a
  # JSONL line per page view via lib/visits.ts. Pre-create with the same
  # ownership rules so the service user can write from first request.
  touch /var/log/ff-host-visits.jsonl
  chown "$FF_USER":"$FF_USER" /var/log/ff-host-visits.jsonl 2>/dev/null || true
  chmod 0640 /var/log/ff-host-visits.jsonl 2>/dev/null || true

  # v0.0.27 — generate FF_AUDIT_SECRET (HMAC chain key) if missing.
  # Mode 0400, owned by ff-host. Read by the host-api process; reviewers
  # use it to verify the chain end-to-end. Rotation strategy: roll the
  # file under a new path + start a fresh log; never reuse the secret.
  if [ ! -f /etc/ff-host/audit_secret ]; then
    install -m 0400 -o "$FF_USER" -g "$FF_USER" /dev/null /etc/ff-host/audit_secret
    head -c 32 /dev/urandom | xxd -p | tr -d '\n' > /etc/ff-host/audit_secret
    chmod 0400 /etc/ff-host/audit_secret
    chown "$FF_USER":"$FF_USER" /etc/ff-host/audit_secret
  fi

  # v0.0.27 — make the audit log append-only at the FS layer. Even if an
  # attacker lands on the host as ff-host (or root), they cannot truncate
  # or rewrite history without first running `chattr -a` (which itself
  # requires CAP_LINUX_IMMUTABLE — typically only available to root with
  # the real cap, not to a contained / sandboxed process). Idempotent:
  # re-runs are no-ops if the flag is already set. Best-effort: we don't
  # fail bootstrap if chattr isn't available (e.g. some virtualised FS).
  if command -v chattr >/dev/null 2>&1; then
    chattr +a /var/log/ff-host-audit.jsonl 2>/dev/null || true
  fi
  step dirs ok "created + chowned + audit chain key + chattr +a"
}

step_bearer() {
  if [ -z "${API_TOKEN}" ]; then
    if [ -f "$FF_BEARER" ]; then
      step bearer skipped "$FF_BEARER already exists, no API_TOKEN supplied"
      return
    fi
    step bearer error "API_TOKEN env var not set and no existing bearer; aborting"
    exit 2
  fi
  # v0.0.74 — if an existing bearer is identical to the new API_TOKEN we skip;
  # otherwise we rotate. Old behaviour ("never rewrite") wedged Add-host
  # retries: a failed bootstrap left a bearer the new admin row didn't have,
  # smoke test then 401'd. (BUG-BOOT-2)
  if [ -f "$FF_BEARER" ]; then
    local existing
    existing="$(cat "$FF_BEARER" 2>/dev/null || true)"
    if [ "$existing" = "$API_TOKEN" ]; then
      step bearer skipped "$FF_BEARER already matches supplied API_TOKEN"
      return
    fi
    rm -f "$FF_BEARER"
    # Fall through to rewrite the bearer below.
  fi
  # v0.0.74 — wrap umask in a subshell so it does NOT leak into later steps
  # (npm install / build). A leaked `umask 0277` strips the execute bit from
  # every file npm installs, turning `tsc`, `next`, `prisma` into mode 0400
  # binaries that the build step then can't run. Same fix in step_env.
  (
    umask 0277
    printf '%s' "$API_TOKEN" > "$FF_BEARER"
  )
  chmod 0400 "$FF_BEARER"
  chown "$FF_USER":"$FF_USER" "$FF_BEARER"
  step bearer ok "wrote $FF_BEARER (0400)"
}

step_env() {
  if [ -f "$FF_ENV" ]; then
    step env skipped "$FF_ENV already exists"
    # license_id may have arrived on a re-run after the env file was sealed
    # (admin first provisioned without a license, then renewed). Update the
    # standalone license_id file so the heartbeat picks it up without
    # rewriting the whole env file.
    sync_license_id_file
    return
  fi
  # v0.0.74 — same subshell-scoped umask as step_bearer; see comment there.
  (
    umask 0277
    cat > "$FF_ENV" <<EOF
ADMIN_EMAIL=$ADMIN_EMAIL
HOST_API_BIND=127.0.0.1
HOST_API_PORT=3001
# FF_REPO_DIR is the repo root; host-api expects to find renderer/ alongside it
# (it calls node \$FF_REPO_DIR/renderer/dist/cli.js). In the monorepo that's
# \$FF_REPO_DIR/vms/renderer, so we point the runtime at the vms/ subdir.
FF_REPO_DIR=$FF_REPO_DIR/vms
FF_SITES_DIR=$FF_SITES_DIR
FF_WWW_DIR=$FF_WWW_DIR
FF_BEARER_FILE=$FF_BEARER
FF_AUDIT_FILE=/var/log/ff-host-audit.jsonl
FF_AUDIT_SECRET_FILE=/etc/ff-host/audit_secret
FF_NGINX_SITES=/etc/nginx/sites-enabled
FF_NGINX_TEMPLATE=$FF_REPO_DIR/vms/nginx/site.conf.template
FF_PDF_VIEWER_DIR=$FF_SHARED_PDFJS
FF_LICENSE_ID=$FF_LICENSE_ID
FF_HEARTBEAT=$FF_HEARTBEAT
FF_HEARTBEAT_ENDPOINT=$FF_HEARTBEAT_ENDPOINT
EOF
  )
  chmod 0400 "$FF_ENV"
  chown "$FF_USER":"$FF_USER" "$FF_ENV"
  sync_license_id_file
  step env ok "wrote $FF_ENV"
}

# Standalone /etc/ff-host/license_id file so the heartbeat script (running as
# root, not as ff-host) can read it without inheriting the rest of the env.
sync_license_id_file() {
  local lf="$FF_ETC/license_id"
  if [ -z "$FF_LICENSE_ID" ]; then
    return 0
  fi
  if [ -r "$lf" ] && [ "$(cat "$lf" 2>/dev/null)" = "$FF_LICENSE_ID" ]; then
    return 0
  fi
  # v0.0.74 — subshell so this umask change cannot leak (same fix as step_bearer).
  (
    umask 0177
    printf '%s\n' "$FF_LICENSE_ID" > "$lf"
  )
  chmod 0440 "$lf"
  chown root:"$FF_USER" "$lf" 2>/dev/null || true
}

step_heartbeat() {
  # Install the daily license-presence beacon. Sends sha256(license_id) plus
  # host-api version. Receiver records source IP. Disclosed in EULA §6.2 and
  # opt-out via FF_HEARTBEAT=off in /etc/ff-host/env (Enterprise tier).
  local src_script="$FF_REPO_DIR/vms/host-heartbeat.sh"
  local dst_script=/usr/local/sbin/ff-host-heartbeat
  local src_unit="$FF_REPO_DIR/vms/systemd/ff-host-heartbeat.service"
  local dst_unit=/etc/systemd/system/ff-host-heartbeat.service
  local src_timer="$FF_REPO_DIR/vms/systemd/ff-host-heartbeat.timer"
  local dst_timer=/etc/systemd/system/ff-host-heartbeat.timer

  if [ ! -f "$src_script" ] || [ ! -f "$src_unit" ] || [ ! -f "$src_timer" ]; then
    # Older source trees (pre-v0.0.59) lack the heartbeat assets. Skip
    # silently — bootstrap is meant to be re-runnable against newer code.
    step heartbeat skipped "heartbeat assets not present in source tree"
    return 0
  fi

  install -o root -g root -m 0755 "$src_script" "$dst_script"

  local changed=0
  if ! cmp -s "$src_unit" "$dst_unit"; then
    install -o root -g root -m 0644 "$src_unit" "$dst_unit"
    changed=1
  fi
  if ! cmp -s "$src_timer" "$dst_timer"; then
    install -o root -g root -m 0644 "$src_timer" "$dst_timer"
    changed=1
  fi
  if [ "$changed" = "1" ]; then
    systemctl daemon-reload
  fi

  systemctl enable ff-host-heartbeat.timer >/dev/null 2>&1 || true
  systemctl restart ff-host-heartbeat.timer >/dev/null 2>&1 || true

  if [ -z "$FF_LICENSE_ID" ]; then
    step heartbeat warn "timer enabled but FF_LICENSE_ID unset; will no-op until next bootstrap"
  elif [ "${FF_HEARTBEAT:-on}" = "off" ]; then
    step heartbeat ok "timer enabled, beacon disabled (FF_HEARTBEAT=off)"
  else
    step heartbeat ok "timer enabled, daily beacon active"
  fi
}

step_auto_snapshot() {
  # v0.0.116 — daily auto-snapshot timer. Iterates every site on the
  # host once a day and creates a tar.gz under /var/sites/_backups/
  # <slug>/<ts>.<slot>.tar.gz, where <slot> is weekly / monthly /
  # quarterly. host-api keeps 3 archives per slot per site (oldest
  # pruned). Pre-fix operators only had 10 most-recent manual
  # snapshots — no scheduled coverage and no per-cadence rotation.
  local src_script="$FF_REPO_DIR/vms/host-api/scripts/auto-snapshot.sh"
  local dst_script=/usr/local/sbin/ff-host-auto-snapshot
  local src_unit="$FF_REPO_DIR/vms/host-api/systemd/ff-host-snapshot.service"
  local dst_unit=/etc/systemd/system/ff-host-snapshot.service
  local src_timer="$FF_REPO_DIR/vms/host-api/systemd/ff-host-snapshot.timer"
  local dst_timer=/etc/systemd/system/ff-host-snapshot.timer

  if [ ! -f "$src_script" ] || [ ! -f "$src_unit" ] || [ ! -f "$src_timer" ]; then
    # Pre-v0.0.116 source trees lack the auto-snapshot assets. Skip
    # silently — bootstrap is meant to be re-runnable against newer code.
    step auto_snapshot skipped "auto-snapshot assets not present in source tree"
    return 0
  fi

  install -o root -g root -m 0755 "$src_script" "$dst_script"

  local changed=0
  if ! cmp -s "$src_unit" "$dst_unit"; then
    install -o root -g root -m 0644 "$src_unit" "$dst_unit"
    changed=1
  fi
  if ! cmp -s "$src_timer" "$dst_timer"; then
    install -o root -g root -m 0644 "$src_timer" "$dst_timer"
    changed=1
  fi
  # The unit's ExecStart points at /opt/ff-host-src/vms/host-api/scripts/
  # auto-snapshot.sh (the source tree we copied above). Both paths are
  # under our control; nothing to chown the tree-side script for.
  if [ "$changed" = "1" ]; then
    systemctl daemon-reload
  fi

  systemctl enable ff-host-snapshot.timer >/dev/null 2>&1 || true
  systemctl start ff-host-snapshot.timer >/dev/null 2>&1 || true
  step auto_snapshot ok "timer enabled, daily 03:30 UTC trigger active"
}

step_cert_check() {
  # v0.0.75 — daily certbot expiry probe. Writes /var/lib/ff-host/cert_expiry.json
  # which host-api's /capabilities reads + forwards to admin during the
  # existing capabilities poll. Operators see a banner before the cert dies.
  local src_script="$FF_REPO_DIR/vms/ff-cert-check.sh"
  local dst_script=/usr/local/sbin/ff-cert-check
  local src_unit="$FF_REPO_DIR/vms/systemd/ff-cert-check.service"
  local dst_unit=/etc/systemd/system/ff-cert-check.service
  local src_timer="$FF_REPO_DIR/vms/systemd/ff-cert-check.timer"
  local dst_timer=/etc/systemd/system/ff-cert-check.timer

  if [ ! -f "$src_script" ] || [ ! -f "$src_unit" ] || [ ! -f "$src_timer" ]; then
    step cert_check skipped "cert-check assets not present in source tree"
    return 0
  fi

  mkdir -p /var/lib/ff-host
  chmod 0755 /var/lib/ff-host
  install -o root -g root -m 0755 "$src_script" "$dst_script"

  local changed=0
  if ! cmp -s "$src_unit" "$dst_unit"; then
    install -o root -g root -m 0644 "$src_unit" "$dst_unit"
    changed=1
  fi
  if ! cmp -s "$src_timer" "$dst_timer"; then
    install -o root -g root -m 0644 "$src_timer" "$dst_timer"
    changed=1
  fi
  if [ "$changed" = "1" ]; then
    systemctl daemon-reload
  fi

  systemctl enable ff-cert-check.timer >/dev/null 2>&1 || true
  systemctl restart ff-cert-check.timer >/dev/null 2>&1 || true

  # Best-effort first run so the file exists before the first capabilities
  # poll. A failed run leaves an empty file; the parser tolerates that.
  systemctl start ff-cert-check.service >/dev/null 2>&1 || true

  step cert_check ok "timer enabled (daily certbot probe)"
}

step_repo() {
  # Case 1: admin pre-uploaded the source via scp/sftp (no .git metadata).
  # This is the preferred path — no GitHub auth needed on the host.
  if [ -f "$FF_REPO_DIR/vms/bootstrap.sh" ] && [ ! -d "$FF_REPO_DIR/.git" ]; then
    step repo ok "source pre-uploaded by admin (no git metadata)"
    return
  fi
  # Case 2: existing git checkout — fetch + fast-forward.
  if [ -d "$FF_REPO_DIR/.git" ]; then
    ( cd "$FF_REPO_DIR" && git fetch --depth=1 origin "$FF_REPO_REF" >/dev/null 2>&1 && git checkout -q "$FF_REPO_REF" && git pull --ff-only >/dev/null 2>&1 ) || true
    ( cd "$FF_REPO_DIR" && git remote set-url origin "https://github.com/antonorlov888/ff_webpage_constuctor_admin.git" ) || true
    step repo ok "updated existing checkout at $FF_REPO_DIR"
    return
  fi
  # Case 3: fresh clone fallback (requires authenticated URL).
  git clone --depth=1 --branch "$FF_REPO_REF" "$FF_REPO_URL" "$FF_REPO_DIR"
  ( cd "$FF_REPO_DIR" && git remote set-url origin "https://github.com/antonorlov888/ff_webpage_constuctor_admin.git" ) || true
  step repo ok "cloned monorepo @ $FF_REPO_REF"
}

# Tarball-uploaded hosts have a complete working tree at $FF_REPO_DIR but no
# .git metadata. That's enough to build + serve, but host-api /self-update
# (F-04) needs a real git checkout to run `git fetch` + `git rev-parse HEAD`
# against /etc/ff-host/expected-commit. Without this step the host would
# permanently 409 `tarball_host` on every auto-update rollout.
#
# We do the migration in-place: git init inside the existing tree, add the
# public monorepo as origin, fetch its refs, and then let the rollout (or an
# operator running bootstrap with FF_REPO_REF set) determine which SHA to
# pin HEAD at. We do NOT force a checkout here — at this point in bootstrap
# the working tree has already been compiled and we don't want to shuffle
# files out from under the upcoming build step. If FF_REPO_REF is set to
# something other than the default `main`, we fall back to a hard checkout
# so the host ends up on the intended ref.
#
# Idempotent: if .git already exists we skip.
step_git_init_if_tarball() {
  if [ -d "$FF_REPO_DIR/.git" ]; then
    step git_init_if_tarball skipped "repo already has .git metadata"
    return
  fi
  if [ ! -f "$FF_REPO_DIR/vms/bootstrap.sh" ]; then
    # Shouldn't happen — step_repo would have errored out — but refuse to run
    # git init against a half-initialized directory rather than silently
    # produce a broken-ish checkout.
    step git_init_if_tarball error "$FF_REPO_DIR missing vms/bootstrap.sh"
    exit 6
  fi
  local url="https://github.com/antonorlov888/ff_webpage_constuctor_admin.git"
  # Pre-register path as safe so `fatal: detected dubious ownership` doesn't
  # kill git the moment it notices the dir is owned by a different user. Must
  # come before any git command touches $FF_REPO_DIR.
  #
  # v0.0.25 — re-audit caught the previous wildcard `safe.directory '*'` which
  # disabled git's ownership check globally for ALL paths on the host.
  # Tightened to ONLY the ff repo dir.
  git config --system --add safe.directory "$FF_REPO_DIR" 2>/dev/null || true
  (
    cd "$FF_REPO_DIR"
    git init -q
    # `git remote add origin <url>` errors if origin already exists; a
    # set-url after is the idempotent form.
    git remote add origin "$url" 2>/dev/null || true
    git remote set-url origin "$url"
    # Fetch tags + branches so subsequent self-update can resolve refs. A
    # failure here is NOT fatal — the host is still serviceable, it just
    # can't self-update until the network is fixed. We emit a warn-level
    # step instead of bailing out of bootstrap entirely.
    #
    # v0.0.74 — also redirect git's stderr to /dev/null on failure so the
    # operator UI doesn't surface the alarming `fatal: could not read
    # Username for 'https://github.com'` line. Private-monorepo customers
    # (no GH_TOKEN on host) hit this every time and report it as a P0
    # red flag. (BUG-BOOT-3)
    if ! git fetch --tags --quiet origin 2>/dev/null; then
      echo "[bootstrap] git fetch --tags failed; self-update will not work until retried" >&2
      exit 0
    fi
  ) || {
    step git_init_if_tarball warn "git init/fetch had problems (non-fatal)"
    return
  }
  # .git was created by root; hand it (along with the rest of the tree, done
  # by step_build's own chown) to ff-host so host-api can run git inside it
  # during /self-update.
  chown -R "$FF_USER":"$FF_USER" "$FF_REPO_DIR/.git" 2>/dev/null || true
  step git_init_if_tarball ok "converted tarball layout to git-backed at $FF_REPO_DIR"
}

step_build() {
  # Install WITH devDependencies — typescript/tsc is a devDep and is required
  # for `npm run build`. --omit=dev would silently skip it and we'd fail with
  # "tsc: not found" in build. We prune back to prod-only after build below.
  #
  # v0.0.70 — each npm ci / npm run build runs through `_retry_build_step`
  # which tries up to twice (initial + 1 retry after 5s) and captures the
  # last 30 lines of stdout+stderr into /var/log/ff-bootstrap-build.log.
  # The step's `error` detail then includes the tail so the operator (and
  # the admin UI's stream consumer) sees the real npm error instead of the
  # opaque "host-api npm run build failed". The retry handles the most
  # common production failure: a flaky native-binary download (esbuild,
  # sharp, etc.) or a transient registry timeout — both of which clear on
  # the second attempt. Genuine deterministic build errors still fail
  # after the second try and surface the captured tail.
  _retry_build_step "vms/host-api"  "npm ci --no-audit --no-fund" "npm ci failed in vms/host-api"
  _retry_build_step "vms/host-api"  "npm run build"               "host-api npm run build failed"
  _retry_build_step "vms/renderer"  "npm ci --no-audit --no-fund" "npm ci failed in vms/renderer"
  _retry_build_step "vms/renderer"  "npm run build"               "renderer npm run build failed"
  # Prune dev deps for smaller footprint after build.
  ( cd "$FF_REPO_DIR/vms/host-api" && npm prune --omit=dev >/dev/null 2>&1 || true )
  ( cd "$FF_REPO_DIR/vms/renderer" && npm prune --omit=dev >/dev/null 2>&1 || true )
  chown -R "$FF_USER":"$FF_USER" "$FF_REPO_DIR"
  step build ok "host-api + renderer compiled"
}

# v0.0.70 — run a build sub-step inside $FF_REPO_DIR/$1 with auto-retry +
# captured tail. $2 is the command, $3 is the human-readable error label.
# On final failure: write the last 30 lines to /var/log/ff-bootstrap-build.log
# (operator-readable) AND inject them into the step's `error` JSON detail
# (admin UI consumes this) before exit 5.
_retry_build_step() {
  local subdir="$1"
  local cmd="$2"
  local label="$3"
  local log="/var/log/ff-bootstrap-build.log"
  local attempt
  for attempt in 1 2; do
    if ( cd "$FF_REPO_DIR/$subdir" && eval "$cmd" ) > "$log" 2>&1; then
      return 0
    fi
    if [ "$attempt" -eq 1 ]; then
      printf '[bootstrap] %s failed (attempt 1) — retrying in 5s\n' "$label" >&2
      sleep 5
    fi
  done
  # Both attempts failed. Surface the captured tail in the audit JSON so
  # the operator doesn't have to SSH in to read the log.
  local tail_lines
  tail_lines=$(tail -n 30 "$log" 2>/dev/null | tr '\n' ' ' | tr -s ' ' | sed 's/"/'\''/g' | head -c 1000)
  step build error "${label} (after retry); last 30 lines: ${tail_lines}"
  exit 5
}

step_pdfjs() {
  # Drop prebuilt pdfjs-dist viewer into /var/sites/_shared/pdf-viewer.
  if [ -f "$FF_SHARED_PDFJS/viewer.html" ]; then
    step pdfjs skipped "viewer already present"
    return
  fi
  mkdir -p "$FF_SHARED_PDFJS"
  # pdfjs-dist ships a web/ dir with viewer.html + build/ worker. Install into a temp dir then copy.
  local TMP
  TMP=$(mktemp -d)
  ( cd "$TMP" && npm init -y >/dev/null 2>&1 && npm install --no-audit --no-fund --no-save pdfjs-dist@4 >/dev/null 2>&1 ) || {
    step pdfjs warn "npm install pdfjs-dist failed; stub viewer will be used"
    rm -rf "$TMP"
    return
  }
  if [ -d "$TMP/node_modules/pdfjs-dist/web" ]; then
    cp -r "$TMP/node_modules/pdfjs-dist/web/." "$FF_SHARED_PDFJS/"
  fi
  if [ -d "$TMP/node_modules/pdfjs-dist/build" ]; then
    mkdir -p "$FF_SHARED_PDFJS/build"
    cp -r "$TMP/node_modules/pdfjs-dist/build/." "$FF_SHARED_PDFJS/build/"
  fi
  rm -rf "$TMP"
  # pdfjs-dist v4+ npm package no longer ships the prebuilt web/ viewer.
  # Ship our own minimal viewer that drives pdfjs via build/pdf.min.mjs and
  # disables copy/right-click to honour the "view-only" contract (§5.5).
  if [ -f "$FF_REPO_DIR/vms/pdf-viewer/viewer.html" ]; then
    install -m 0644 -o "$FF_USER" -g "$FF_USER" \
      "$FF_REPO_DIR/vms/pdf-viewer/viewer.html" \
      "$FF_SHARED_PDFJS/viewer.html"
  fi
  chown -R "$FF_USER":"$FF_USER" "$FF_SHARED_PDFJS"
  # pdfjs-dist tarball unpacks files 0400 / dirs 0500, which the nginx worker
  # (www-data) can't even stat; the viewer would render blank with [crit]
  # permission-denied lines in error.log. Keep owner ff-host but grant
  # world-read + directory traversal so nginx can serve the static assets.
  find "$FF_SHARED_PDFJS" -type d -exec chmod a+rx {} \;
  find "$FF_SHARED_PDFJS" -type f -exec chmod a+r {} \;
  step pdfjs ok "pdfjs-dist viewer installed"
}

step_nginx() {
  # Stage 2 (v0.2.0): keep nginx.conf refreshed if the on-disk file is missing
  # the new limit_req_zone block. Backup+swap when needed so older hosts pick
  # up the ff_pub zone without an operator edit.
  #
  # Stage 3d: also force a refresh when the $ff_lang_seg map isn't present.
  # Older hosts that already have ff_pub would otherwise keep their stale
  # conf and fail the per-site template's nginx -t (undefined variable).
  local have_conf=1
  if ! grep -q "upstream ff_host_api" /etc/nginx/nginx.conf 2>/dev/null; then have_conf=0; fi
  if ! grep -q "ff_pub:10m" /etc/nginx/nginx.conf 2>/dev/null; then have_conf=0; fi
  if ! grep -q "ff_lang_seg" /etc/nginx/nginx.conf 2>/dev/null; then have_conf=0; fi
  if [ "$have_conf" -eq 0 ]; then
    cp /etc/nginx/nginx.conf "/etc/nginx/nginx.conf.bak.$(date +%s)" 2>/dev/null || true
    cp "$FF_REPO_DIR/vms/nginx/nginx.conf" /etc/nginx/nginx.conf
    step nginx_conf ok "installed ff nginx.conf"
  else
    step nginx_conf skipped "ff nginx.conf already in place"
  fi
  # Stage 2 (v0.2.0): install shared security-headers snippet for site.conf.
  mkdir -p /etc/nginx/snippets
  install -m 0644 "$FF_REPO_DIR/vms/nginx/security-headers.conf" \
    /etc/nginx/snippets/ff-security-headers.conf
  step nginx_security_headers ok "installed /etc/nginx/snippets/ff-security-headers.conf"

  # v0.0.46 — RFC 9116 /.well-known/security.txt under the shared dir so
  # every per-site server block can serve it via a uniform alias. Stale
  # copies are overwritten so a security-team email change in source rolls
  # out on the next bootstrap pass without operator intervention.
  mkdir -p /var/sites/_shared/well-known
  install -m 0644 "$FF_REPO_DIR/vms/nginx/security.txt" \
    /var/sites/_shared/well-known/security.txt
  chown -R "$FF_USER":"$FF_USER" /var/sites/_shared/well-known 2>/dev/null || true
  find /var/sites/_shared/well-known -type d -exec chmod a+rx {} \;
  find /var/sites/_shared/well-known -type f -exec chmod a+r {} \;
  step nginx_security_txt ok "installed /var/sites/_shared/well-known/security.txt"

  # Stage 3a (BUG 1): remove the Debian `default` and install a permanent
  # IP-fallback server block that serves the "default" site even when no
  # domain is attached yet.
  step_nginx_ip_fallback

  nginx -t >/dev/null 2>&1 && systemctl reload nginx >/dev/null 2>&1 || systemctl restart nginx
  step nginx_reload ok "reloaded"
}

# Stage 3a (BUG 1) — make /_pdf/ and /pdf-stream reachable on IP-only hosts.
#
# Problem: vms/nginx/site.conf.template is only rendered into
# /etc/nginx/sites-enabled/<slug>.conf when a DOMAIN is attached. Before a
# domain is attached, nginx falls back to Debian's default vhost (missing
# `/_pdf/` and `/pdf-stream`), so opening a PDF from a rendered site returns
# 404 — the exact symptom reported at http://94.131.89.186/.
#
# Fix: install a root-owned IP-fallback vhost at
# /etc/nginx/sites-enabled/00-ip-fallback.conf that:
#   1. Serves /var/www/<default-site>/ on `server_name _` (catch-all).
#   2. Includes the same /_pdf/ alias + /pdf-stream proxy the per-domain
#      template provides.
#
# The `<default-site>` is read from /etc/ff-host/default-site if present,
# otherwise the alphabetically first directory under /var/www/. On re-run
# bootstrap regenerates the fallback to match the current default slug.
#
# Also: nginx's nginx.conf glob is `/etc/nginx/sites-enabled/*.conf`, so the
# Debian default at /etc/nginx/sites-enabled/default (no .conf extension)
# is silently ignored. We nuke it to avoid future confusion; doing so is a
# no-op on hosts where it was already removed.
step_host_selfsigned_tls() {
  # v0.4.4 — generate a self-signed cert for the host's IP-fallback so
  # https://<host-ip>/ works during preview before a real domain is attached.
  # Same posture as admin's install_selfsigned_admin (browser will warn; fine
  # for operator preview, fine for admin of SPV sites poking at a fresh host).
  # Per-domain sites attached via the UI still get real Let's Encrypt certs;
  # this only governs the bare-IP vhost.
  #
  # Opt-out: set FF_HOST_SELFSIGNED_HTTPS=0 in /etc/ff-host/env OR delete
  # /etc/ff-host/tls/cert.pem before re-running bootstrap.
  if [ "${FF_HOST_SELFSIGNED_HTTPS:-1}" = "0" ]; then
    step host_tls skipped "FF_HOST_SELFSIGNED_HTTPS=0"
    return
  fi
  local tls_dir=/etc/ff-host/tls
  mkdir -p "$tls_dir"
  chmod 0755 "$tls_dir"
  if [ -f "$tls_dir/cert.pem" ] && [ -f "$tls_dir/key.pem" ]; then
    step host_tls skipped "existing cert at $tls_dir/cert.pem"
    return
  fi
  local public_ip
  public_ip=$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)
  if [ -z "$public_ip" ]; then public_ip=$(hostname -I | awk '{print $1}' || echo 127.0.0.1); fi
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
    -subj "/CN=$public_ip" \
    -addext "subjectAltName=IP:$public_ip" \
    -keyout "$tls_dir/key.pem" \
    -out   "$tls_dir/cert.pem" >/dev/null 2>&1 || {
      step host_tls warn "openssl req failed; continuing without HTTPS on IP-fallback"
      return
    }
  chmod 0644 "$tls_dir/cert.pem"
  chmod 0640 "$tls_dir/key.pem"
  # nginx (runs as www-data) needs to read both; grant by adjusting group.
  chown root:www-data "$tls_dir/key.pem" 2>/dev/null || true
  step host_tls ok "generated self-signed cert ($tls_dir, CN=$public_ip)"
}

step_nginx_ip_fallback() {
  # 1. Remove the Debian default file so nobody searches "why are my
  #    changes not taking effect" on a file nginx doesn't load.
  if [ -e /etc/nginx/sites-enabled/default ]; then
    rm -f /etc/nginx/sites-enabled/default
  fi
  if [ -e /etc/nginx/sites-available/default ]; then
    # keep the Debian default in sites-available as reference, but ensure
    # it's not symlinked anywhere.
    :
  fi

  # 2. Determine default slug.
  local default_slug=""
  if [ -r /etc/ff-host/default-site ]; then
    default_slug=$(head -n1 /etc/ff-host/default-site | tr -d '\r\n' || true)
  fi
  if [ -z "$default_slug" ]; then
    # Alphabetical first directory under /var/www/ that is not the acme
    # scratch dir and is a valid slug (lowercase letters/digits/hyphens).
    if [ -d "$FF_WWW_DIR" ]; then
      default_slug=$(find "$FF_WWW_DIR" -mindepth 1 -maxdepth 1 -type d \
        -not -name '_acme' \
        -not -name 'html' \
        -not -name '*.new' \
        -not -name '*.prev' \
        -printf '%f\n' 2>/dev/null \
        | grep -E '^[a-z0-9][a-z0-9-]{1,49}$' \
        | sort \
        | head -n1 || true)
    fi
  fi

  local fallback_conf=/etc/nginx/sites-enabled/00-ip-fallback.conf
  if [ -z "$default_slug" ]; then
    # No site deployed yet — emit a minimal fallback that still routes
    # /_pdf/ + /pdf-stream (useful once a site shows up) and returns a
    # 503 on the root so operators see the host is alive but has no
    # content yet.
    cat > "$fallback_conf.new" <<'EOF'
# Stage 3a IP-fallback (no site deployed yet). Regenerated by bootstrap.sh.
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    include /etc/nginx/snippets/ff-security-headers.conf;

    # v0.0.9: slugs live at root — /<slug>/... maps to /var/www/<slug>/...
    # Reserved prefixes (/_pdf/, /pdf-stream, /pdf-search, /sites/, /assets/)
    # are handled by their own location blocks below. Slug validator forbids
    # underscores (SLUG_RE = ^[a-z0-9][a-z0-9-]*$) so /_pdf/ etc can never
    # collide with a real slug. Exact-match (`=`) locations always beat
    # regex. For regex-vs-regex collisions like /sites/... vs /<slug>/...,
    # /sites/... is listed earlier and nginx picks first-match.
    #
    # Stage 3d — `$ff_lang_seg` (defined in nginx.conf) resolves ?lang=ru
    # to "/ru" (or "" for an absent / malformed param). Extra try_files
    # clauses before the original set prefer per-language HTML when it
    # exists. Single-language sites render no <lang>/ subdirectories, so
    # those candidates miss and the original default-language resolution
    # kicks in unchanged.

    # Legacy /site/<slug>/... -> 301 /<slug>/... for a release or two so
    # links and bookmarks from the v0.0.8 and earlier URL shape keep working.
    location ~ ^/site/(?<ff_legacy_slug>[a-z0-9][a-z0-9-]*)(?<ff_legacy_rest>/.*)?$ {
        return 301 /$ff_legacy_slug$ff_legacy_rest;
    }

    location /_pdf/ {
        alias /var/sites/_shared/pdf-viewer/;
        # nginx gotcha: a types{} block INSIDE a location REPLACES the
        # inherited mime map, it does NOT merge with it. So if we declare
        # types { ... mjs; } here for the pdf.js bundle, we MUST also
        # re-declare .html / .css / etc. or they fall back to octet-stream
        # and the browser downloads viewer.html instead of rendering it.
        types {
            text/html                  html htm;
            text/css                   css;
            application/javascript     mjs js;
            image/png                  png;
            image/jpeg                 jpg jpeg;
            image/svg+xml              svg;
            application/json           json;
            application/wasm           wasm;
            font/woff2                 woff2;
            font/woff                  woff;
        }
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Content-Security-Policy "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-eval' 'unsafe-inline' blob:; worker-src 'self' blob:; object-src 'self' data: blob:; frame-ancestors 'self'" always;
        try_files $uri $uri/ =404;
    }

    # Stage 3b BUG A: public token-mint for the PDF viewer.
    location ~ ^/sites/[a-z0-9][a-z0-9-]*/documents/[A-Za-z0-9_-]+/token$ {
        limit_req zone=ff_pub burst=10 nodelay;
        proxy_no_cache 1;
        proxy_cache_bypass 1;
        proxy_pass http://ff_host_api$request_uri;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Referer $http_referer;
        proxy_buffering off;
        proxy_read_timeout 10s;
    }

    # iter-3 — public per-site host-api endpoints called by the renderer
    # (qa, investor portal, capital, viewer activity beacon). Listed BEFORE
    # the slug catch-all so the regex wins on first match, otherwise these
    # 404 from /var/www. See vms/nginx/site.conf.template for the same block.
    location ~ ^/sites/[a-z0-9][a-z0-9-]*/(qa(/.*)?|investor(/.*)?|capital/me|documents/[A-Za-z0-9_-]+/event)$ {
        limit_req zone=ff_pub burst=30 nodelay;
        proxy_no_cache 1;
        proxy_cache_bypass 1;
        proxy_pass http://ff_host_api$request_uri;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Referer $http_referer;
        proxy_buffering off;
        proxy_read_timeout 30s;
    }

    location = /pdf-stream {
        limit_req zone=ff_pub burst=10 nodelay;
        proxy_no_cache 1;
        proxy_cache_bypass 1;
        proxy_pass http://ff_host_api/pdf-stream$is_args$args;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Referer $http_referer;
        proxy_buffering off;
        proxy_read_timeout 60s;
    }

    location = /pdf-page {
        # Stage 3c PDF viewer: server-rendered page PNGs (pdftoppm).
        limit_req zone=ff_pub burst=30 nodelay;
        proxy_pass http://ff_host_api/pdf-page$is_args$args;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Referer $http_referer;
        proxy_buffering off;
        proxy_read_timeout 30s;
    }

    location = /pdf-search {
        # v0.4.1 PDF in-page text search (pdftotext, cached per page).
        limit_req zone=ff_pub burst=20 nodelay;
        proxy_pass http://ff_host_api/pdf-search$is_args$args;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Referer $http_referer;
        proxy_buffering off;
        proxy_read_timeout 30s;
    }

    # v0.0.9 — slug-at-root catch-all. Kept AFTER all specific regex
    # locations so /sites/.../documents/.../token etc still win.
    # v0.0.46 — limit_req here closes the bandwidth-DoS gap pentesters
    # flagged: every public GET on a host with no domain attached fell
    # through to this regex without rate-limiting (the per-site vhost
    # template DID have it, but the IP-fallback didn't until now).
    location ~ ^/(?<ff_slug>[a-z0-9][a-z0-9-]*)(/(?<ff_rest>.*))?$ {
        limit_req zone=ff_pub burst=60 nodelay;
        root /var/www;
        try_files /$ff_slug$ff_lang_seg/$ff_rest /$ff_slug$ff_lang_seg/$ff_rest/index.html /$ff_slug$ff_lang_seg/index.html /$ff_slug/$ff_rest /$ff_slug/$ff_rest/index.html /$ff_slug/index.html =404;
    }

    # v0.0.46 — RFC 9116 security contact (public).
    location = /.well-known/security.txt {
        alias /var/sites/_shared/well-known/security.txt;
        default_type "text/plain";
        add_header Cache-Control "public, max-age=86400" always;
    }

    location / {
        return 503 "No site deployed yet.\n";
        default_type text/plain;
    }
}
EOF
  else
    # Default site found — serve its /var/www/<slug>/ on the catch-all.
    local www_root="$FF_WWW_DIR/$default_slug"
    cat > "$fallback_conf.new" <<EOF
# Stage 3a IP-fallback. Regenerated by bootstrap.sh. Points at the first
# deployed site ($default_slug) so hitting the host's bare IP still shows
# something useful and /_pdf/ + /pdf-stream continue to work before a
# domain is attached.
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    root $www_root;
    index index.html;

    include /etc/nginx/snippets/ff-security-headers.conf;

    # v0.0.9 — legacy /site/<slug>/... -> 301 /<slug>/... so bookmarks and
    # links from v0.0.8 and earlier URL shape keep working for a release or
    # two. Must come before the catch-all so nginx picks it on first-match.
    location ~ ^/site/(?<ff_legacy_slug>[a-z0-9][a-z0-9-]*)(?<ff_legacy_rest>/.*)?\$ {
        return 301 /\$ff_legacy_slug\$ff_legacy_rest;
    }

    # v0.0.9 slug-at-root catch-all. Non-$default_slug slugs on the same
    # host now serve at /<slug>/... (no more /site/ prefix). $default_slug
    # also serves at /<$default_slug>/ as a duplicate-URL — we may 301 it
    # to / in a later release but leave both working for now.
    #
    # Stage 3d — extra try_files clauses prefer /var/www/<slug>/<lang>/...
    # when ?lang=<code> is present (\$ff_lang_seg is defined by the
    # global map in nginx.conf; "" for an absent or malformed param).
    location ~ ^/(?<ff_slug>[a-z0-9][a-z0-9-]*)(/(?<ff_rest>.*))?\$ {
        limit_req zone=ff_pub burst=60 nodelay;
        root /var/www;
        try_files /\$ff_slug\$ff_lang_seg/\$ff_rest /\$ff_slug\$ff_lang_seg/\$ff_rest/index.html /\$ff_slug\$ff_lang_seg/index.html /\$ff_slug/\$ff_rest /\$ff_slug/\$ff_rest/index.html /\$ff_slug/index.html =404;
    }

    # Stage 3d — language-aware root for the default slug. Same pattern as
    # the per-site vhost template.
    location = / {
        limit_req zone=ff_pub burst=60 nodelay;
        try_files \$ff_lang_seg/index.html /index.html =404;
    }

    location / {
        limit_req zone=ff_pub burst=60 nodelay;
        try_files \$uri \$uri/ =404;
    }

    # v0.0.46 — RFC 9116 security contact (public).
    location = /.well-known/security.txt {
        alias /var/sites/_shared/well-known/security.txt;
        default_type "text/plain";
        add_header Cache-Control "public, max-age=86400" always;
    }

    location /assets/ {
        expires 5m;
        add_header Cache-Control "public, max-age=300" always;
    }

    location /_pdf/ {
        alias /var/sites/_shared/pdf-viewer/;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Content-Security-Policy "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-eval' 'unsafe-inline' blob:; worker-src 'self' blob:; object-src 'self' data: blob:; frame-ancestors 'self'" always;
        try_files \$uri \$uri/ =404;
    }

    # Stage 3b BUG A: public token-mint for the PDF viewer.
    location ~ ^/sites/[a-z0-9][a-z0-9-]*/documents/[A-Za-z0-9_-]+/token\$ {
        limit_req zone=ff_pub burst=10 nodelay;
        proxy_no_cache 1;
        proxy_cache_bypass 1;
        proxy_pass http://ff_host_api\$request_uri;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off;
        proxy_read_timeout 10s;
    }

    # iter-3 — public per-site host-api endpoints (qa, investor, capital,
    # viewer activity beacon). See vms/nginx/site.conf.template for the same.
    location ~ ^/sites/[a-z0-9][a-z0-9-]*/(qa(/.*)?|investor(/.*)?|capital/me|documents/[A-Za-z0-9_-]+/event)\$ {
        limit_req zone=ff_pub burst=30 nodelay;
        proxy_no_cache 1;
        proxy_cache_bypass 1;
        proxy_pass http://ff_host_api\$request_uri;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off;
        proxy_read_timeout 30s;
    }

    location = /pdf-stream {
        limit_req zone=ff_pub burst=10 nodelay;
        proxy_no_cache 1;
        proxy_cache_bypass 1;
        proxy_pass http://ff_host_api/pdf-stream\$is_args\$args;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off;
        proxy_read_timeout 60s;
    }

    location = /pdf-page {
        limit_req zone=ff_pub burst=30 nodelay;
        proxy_pass http://ff_host_api/pdf-page\$is_args\$args;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off;
        proxy_read_timeout 30s;
    }

    location = /pdf-search {
        # v0.4.1 PDF in-page text search (pdftotext, cached per page).
        limit_req zone=ff_pub burst=20 nodelay;
        proxy_pass http://ff_host_api/pdf-search\$is_args\$args;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off;
        proxy_read_timeout 30s;
    }

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/_acme;
        default_type "text/plain";
        try_files \$uri =404;
    }
}
EOF
  fi

  # v0.4.4 — if a self-signed cert exists, append an HTTPS server block that
  # mirrors the HTTP vhost. We keep HTTP serving (for ACME challenges and for
  # anyone who hit `http://` directly) but also offer `https://<ip>/`. Users
  # get a browser cert warning on first visit (self-signed, bare IP) which is
  # fine for admin preview — per-domain attachments get real Let's Encrypt
  # certs separately.
  if [ -f /etc/ff-host/tls/cert.pem ] && [ -f /etc/ff-host/tls/key.pem ]; then
    # Build HTTPS-vhost root: same default slug as the HTTP block, or
    # /var/www (returning 503 at /) when no site has been deployed yet.
    local https_root="${www_root:-$FF_WWW_DIR}"
    local https_has_default=0
    if [ -n "$default_slug" ]; then https_has_default=1; fi
    # Double-quoted heredoc — local shell vars expand; nginx vars ($uri,
    # $host etc.) escaped as \$.
    cat >> "$fallback_conf.new" <<HTTPS_EOF

# v0.4.4 — HTTPS mirror of the IP-fallback vhost. Self-signed cert at
# /etc/ff-host/tls/. Browser will warn on first visit (bare-IP cert).
server {
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    server_name _;

    ssl_certificate     /etc/ff-host/tls/cert.pem;
    ssl_certificate_key /etc/ff-host/tls/key.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    root $https_root;
    index index.html;

    include /etc/nginx/snippets/ff-security-headers.conf;

    # Same /site/<slug>/ catch-all as HTTP.
    location ~ ^/site/(?<ff_https_slug>[a-z0-9][a-z0-9-]*)(/(?<ff_https_rest>.*))?\$ {
        root /var/www;
        try_files /\$ff_https_slug\$ff_lang_seg/\$ff_https_rest /\$ff_https_slug\$ff_lang_seg/\$ff_https_rest/index.html /\$ff_https_slug\$ff_lang_seg/index.html /\$ff_https_slug/\$ff_https_rest /\$ff_https_slug/\$ff_https_rest/index.html /\$ff_https_slug/index.html =404;
    }

    # /_pdf/ (viewer bundle) — same types + CSP as the HTTP vhost.
    location /_pdf/ {
        alias /var/sites/_shared/pdf-viewer/;
        types {
            text/html              html htm;
            text/css               css;
            application/javascript mjs js;
            image/png              png;
            image/jpeg             jpg jpeg;
            image/svg+xml          svg;
            application/json       json;
            application/wasm       wasm;
            font/woff2             woff2;
            font/woff              woff;
        }
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Content-Security-Policy "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-eval' 'unsafe-inline' blob:; worker-src 'self' blob:; object-src 'self' data: blob:; frame-ancestors 'self'" always;
        try_files \$uri \$uri/ =404;
    }

    location ~ ^/sites/[a-z0-9][a-z0-9-]*/documents/[A-Za-z0-9_-]+/token\$ {
        limit_req zone=ff_pub burst=10 nodelay;
        proxy_no_cache 1; proxy_cache_bypass 1;
        proxy_pass http://ff_host_api\$request_uri;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off; proxy_read_timeout 10s;
    }
    # iter-3 — public per-site host-api endpoints over HTTPS.
    location ~ ^/sites/[a-z0-9][a-z0-9-]*/(qa(/.*)?|investor(/.*)?|capital/me|documents/[A-Za-z0-9_-]+/event)\$ {
        limit_req zone=ff_pub burst=30 nodelay;
        proxy_no_cache 1; proxy_cache_bypass 1;
        proxy_pass http://ff_host_api\$request_uri;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off; proxy_read_timeout 30s;
    }
    location = /pdf-stream {
        limit_req zone=ff_pub burst=10 nodelay;
        proxy_no_cache 1; proxy_cache_bypass 1;
        proxy_pass http://ff_host_api/pdf-stream\$is_args\$args;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off; proxy_read_timeout 60s;
    }
    location = /pdf-page {
        limit_req zone=ff_pub burst=30 nodelay;
        proxy_pass http://ff_host_api/pdf-page\$is_args\$args;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off; proxy_read_timeout 30s;
    }
    location = /pdf-search {
        limit_req zone=ff_pub burst=20 nodelay;
        proxy_pass http://ff_host_api/pdf-search\$is_args\$args;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Referer \$http_referer;
        proxy_buffering off; proxy_read_timeout 30s;
    }

    # v0.0.55 — slug-at-root catch-all. Pre-v0.0.55 the HTTPS IP-fallback
    # only had /site/<slug>/ legacy redirects; /<slug>/... fell through to
    # the generic location / which returned 404 because root was
    # /var/www/<default_slug>. Adding the same regex the HTTP block has so
    # /<slug>/... works on TLS too (defense-in-depth for the recurring
    # "site at domain/<slug> but not at domain" customer report).
    #
    # v0.0.64 — MOVED to after /_pdf/, /sites/.../token, /pdf-stream,
    # /pdf-page, /pdf-search. Nginx picks the FIRST matching regex
    # location, so when this catch-all came first it grabbed
    # /sites/home/documents/<id>/token and returned 404 from /var/www
    # (no such file), breaking the entire PDF viewer over TLS. Same
    # ordering convention as the HTTP block above ("Kept AFTER all
    # specific regex locations").
    location ~ ^/(?<ff_https2_slug>[a-z0-9][a-z0-9-]*)(/(?<ff_https2_rest>.*))?\$ {
        limit_req zone=ff_pub burst=60 nodelay;
        root /var/www;
        try_files /\$ff_https2_slug\$ff_lang_seg/\$ff_https2_rest /\$ff_https2_slug\$ff_lang_seg/\$ff_https2_rest/index.html /\$ff_https2_slug\$ff_lang_seg/index.html /\$ff_https2_slug/\$ff_https2_rest /\$ff_https2_slug/\$ff_https2_rest/index.html /\$ff_https2_slug/index.html =404;
    }

    # Root + generic. When a default slug exists we serve its index; when
    # not, return the same 503 as the HTTP vhost.
    location = / {
        limit_req zone=ff_pub burst=60 nodelay;
HTTPS_EOF
    if [ "$https_has_default" -eq 1 ]; then
      cat >> "$fallback_conf.new" <<HTTPS_EOF
        try_files \$ff_lang_seg/index.html /index.html =404;
HTTPS_EOF
    else
      cat >> "$fallback_conf.new" <<'HTTPS_EOF'
        return 503 "No site deployed yet.\n";
        default_type text/plain;
HTTPS_EOF
    fi
    cat >> "$fallback_conf.new" <<HTTPS_EOF
    }
    location / {
        limit_req zone=ff_pub burst=60 nodelay;
        try_files \$uri \$uri/ =404;
    }
}
HTTPS_EOF
  fi

  # Validate before swapping — a broken IP-fallback would take the whole
  # nginx instance down.
  chmod 0644 "$fallback_conf.new"
  chown root:root "$fallback_conf.new"
  mv "$fallback_conf.new" "$fallback_conf"
  if nginx -t >/dev/null 2>&1; then
    step nginx_ip_fallback ok "installed $fallback_conf (default_slug=${default_slug:-none})"
  else
    # If the new conf breaks nginx -t, back it out so the host stays up.
    rm -f "$fallback_conf"
    step nginx_ip_fallback error "nginx -t rejected $fallback_conf; reverted"
    exit 7
  fi
}

step_systemd() {
  if [ ! -f /etc/systemd/system/ff-host-api.service ] || \
     ! cmp -s "$FF_REPO_DIR/vms/systemd/ff-host-api.service" /etc/systemd/system/ff-host-api.service; then
    cp "$FF_REPO_DIR/vms/systemd/ff-host-api.service" /etc/systemd/system/ff-host-api.service
    systemctl daemon-reload
    step systemd_unit ok "installed/updated"
  else
    step systemd_unit skipped "unit unchanged"
  fi
  systemctl enable ff-host-api >/dev/null 2>&1 || true
  systemctl restart ff-host-api
  # Quick readiness check
  local tries=0
  while [ $tries -lt 20 ]; do
    if curl -sf http://127.0.0.1:3001/healthz >/dev/null 2>&1; then
      step service ok "healthz returned ok"
      return
    fi
    tries=$((tries + 1))
    sleep 0.5
  done
  step service error "healthz did not return ok within 10s"
  exit 3
}

step_certbot_wrapper() {
  # F-03: narrow certbot privilege — install a root-owned wrapper that takes
  # a single --domain <fqdn> argument and execs a hard-coded certbot command.
  # Sudoers grants NOPASSWD on the wrapper path, NOT on `/usr/bin/certbot *`.
  local src="$FF_REPO_DIR/vms/ff-certbot"
  local dst=/usr/local/bin/ff-certbot
  if [ ! -f "$src" ]; then
    step certbot_wrapper error "wrapper missing at $src"
    exit 4
  fi
  install -o root -g root -m 0755 "$src" "$dst"
  step certbot_wrapper ok "installed $dst"
}

step_fail2ban() {
  # Stage 2 (v0.2.1): install fail2ban with the host-scoped filter and jails.
  if ! dpkg -s fail2ban >/dev/null 2>&1; then
    if ! DEBIAN_FRONTEND=noninteractive apt-get install -y -qq fail2ban; then
      step fail2ban warn "apt install fail2ban failed; skipping"
      return 0
    fi
  fi
  install -m 0644 "$FF_REPO_DIR/vms/fail2ban/filter.d/ff-host-public.conf" \
    /etc/fail2ban/filter.d/ff-host-public.conf
  # v0.0.117 — document-viewer abuse jail (per-document /pdf-stream
  # token-brute-force protection). Source filter ships with the host
  # release; pre-v0.0.117 trees lack the file so we conditionally
  # install it for forward-compat.
  if [ -f "$FF_REPO_DIR/vms/fail2ban/filter.d/ff-host-docs.conf" ]; then
    install -m 0644 "$FF_REPO_DIR/vms/fail2ban/filter.d/ff-host-docs.conf" \
      /etc/fail2ban/filter.d/ff-host-docs.conf
  fi
  install -m 0644 "$FF_REPO_DIR/vms/fail2ban/jail.d/ff-host.conf" \
    /etc/fail2ban/jail.d/ff-host.conf
  systemctl enable fail2ban >/dev/null 2>&1 || true
  systemctl reload fail2ban 2>/dev/null || systemctl restart fail2ban || true
  step fail2ban ok "installed fail2ban jails"
}

step_ufw() {
  # Stage 2 (v0.2.1): default deny incoming, allow 22/80/443.
  # host-api stays 127.0.0.1-only (enforced by binding); UFW is
  # belt-and-suspenders against a future mis-bind.
  if ! dpkg -s ufw >/dev/null 2>&1; then
    if ! DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ufw; then
      step ufw warn "apt install ufw failed; skipping"
      return 0
    fi
  fi
  ufw --force default deny incoming >/dev/null
  ufw --force default allow outgoing >/dev/null
  ufw allow 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  step ufw ok "ufw enabled (22/80/443)"
}

step_sudoers() {
  # ff-host needs to reload nginx and run ff-certbot without a password prompt.
  # Drop a minimal sudoers file (owned by root, 0440).
  # F-03: always refresh this file — older installs may still have the
  # over-broad `/usr/bin/certbot *` rule, which we must replace.
  local f=/etc/sudoers.d/ff-host
  cat > "$f.new" <<EOF
Defaults:$FF_USER !requiretty
# v0.0.42: ff-certbot reads ADMIN_EMAIL from env to drive certbot's -m flag.
# Without env_keep, sudo's default env_reset wipes ADMIN_EMAIL and the wrapper
# falls back to its hard-coded admin@example.com — which Let's Encrypt rejects
# with "ACME server believes admin@example.com is an invalid email". Adding
# the var to the per-user env_keep list lets sudo pass it through.
Defaults:$FF_USER env_keep += "ADMIN_EMAIL"
$FF_USER ALL=(root) NOPASSWD: /usr/sbin/nginx -s reload
$FF_USER ALL=(root) NOPASSWD: /usr/sbin/nginx -t
$FF_USER ALL=(root) NOPASSWD: /usr/local/bin/ff-certbot
$FF_USER ALL=(root) NOPASSWD: /bin/systemctl restart ff-host-api
$FF_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart ff-host-api
# v0.0.25 — re-audit caught the previous wildcard on /etc/nginx/sites-enabled/*.conf
# allowed ff-host to write/remove ANY nginx site (e.g. clobber an unrelated
# vhost). Tightened: only ff-managed slugs match the canonical pattern
# (lowercase-letters/digits/dashes, ending in '.ff.conf'). We rename the
# emitted target from <slug>.conf to <slug>.ff.conf so the sudoers glob
# can't match an operator-managed vhost like 'customer-extranet.conf'.
$FF_USER ALL=(root) NOPASSWD: /usr/bin/install -m 0644 /var/sites/[a-z0-9][a-z0-9-]*.nginx.conf.tmp /etc/nginx/sites-enabled/[a-z0-9][a-z0-9-]*.ff.conf
$FF_USER ALL=(root) NOPASSWD: /usr/bin/rm -f /etc/nginx/sites-enabled/[a-z0-9][a-z0-9-]*.ff.conf
# v0.0.117 — admin can list/unban/ban via fail2ban. Restricted to the
# three jails bootstrap.sh actually installs: sshd, ff-host-public,
# ff-host-docs. Pre-fix the sudoers grants named jails ('nginx-http-
# auth', 'recidive') that bootstrap never installed, while the real
# jails were left ungranted — so the admin UI's ban-by-IP button
# silently failed for any path. Each verb is its own sudoers line so
# arbitrary fail2ban-client subcommands stay blocked.
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client status sshd
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client status ff-host-public
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client status ff-host-docs
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client set sshd unbanip *
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client set sshd banip *
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client set ff-host-public unbanip *
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client set ff-host-public banip *
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client set ff-host-docs unbanip *
$FF_USER ALL=(root) NOPASSWD: /usr/bin/fail2ban-client set ff-host-docs banip *
EOF
  chmod 0440 "$f.new"
  # visudo -c validates syntax before we swap in the new file.
  if visudo -cf "$f.new" >/dev/null 2>&1; then
    mv "$f.new" "$f"
    step sudoers ok "installed/refreshed $f"
  else
    rm -f "$f.new"
    step sudoers error "visudo -c rejected new sudoers file"
    exit 4
  fi
}

main() {
  need_root
  step bootstrap_start ok "user=$(id -un) host=$(hostname) date=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  step_apt_install
  step_nodejs
  step_timesyncd
  step_user
  step_dirs
  step_bearer
  step_env
  step_repo
  # Idempotent tarball -> git migration. Runs after step_repo so we know the
  # working tree is fully populated. Runs BEFORE step_build so the build sees
  # a clean dir (git init doesn't touch working-tree files but we want to
  # order invariants explicitly). See function docstring for why this exists.
  step_git_init_if_tarball
  step_build
  step_pdfjs
  step_certbot_wrapper
  step_sudoers
  step_host_selfsigned_tls
  step_nginx
  step_systemd
  step_fail2ban
  step_ufw
  step_heartbeat
  step_auto_snapshot
  step_cert_check
  step bootstrap_done ok "ready"
}

main "$@"

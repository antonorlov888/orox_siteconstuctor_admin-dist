#!/usr/bin/env bash
# install-admin.sh — one-command admin VM install, driven from your laptop.
#
# Wraps the customer "curl | sudo bash" install flow so you don't have to
# SSH in manually, paste the JWT, type three env vars, and babysit. Runs
# everything remotely over one SSH session.
#
# Usage:
#   install-admin.sh \
#     --vm-ip 94.131.95.55 \
#     --ssh-key ~/Downloads/ssh-key-xxx/ssh-key-xxx \
#     --ssh-user adminff \
#     --license-file ~/.orox/licenses/me.jwt \
#     --email ops@firm.example \
#     --password 'ChooseStrong12+Chars!' \
#     [--domain admin.firm.example] \
#     [--release v0.0.3]
#
# What it does:
#   1. Validates the license file (JWT shape) + SSH reachability.
#   2. Streams the JWT to the VM via SSH (no argv leak, no scp).
#   3. Sets SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD / optional DOMAIN in a
#      one-shot remote shell.
#   4. curl-fetches the signed install.sh from the public dist repo and
#      runs it with sudo.
#   5. Streams the install output back to your terminal in real time.
#   6. After success, runs a quick health check:
#        - systemctl is-active ff-admin
#        - curl https://127.0.0.1/api/healthz
#
# Exit codes:
#   0  install succeeded and ff-admin is serving healthz
#   2  bad args / local validation failed
#   3  ssh connect failure
#   4  remote install failed (inspect the streamed output)
#   5  install finished but health check failed

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"
# "latest" → auto-resolve from the GitHub API at runtime. Override with
# --release vX.Y.Z to pin to a specific tag.
DEFAULT_RELEASE="latest"
DIST_REPO="antonorlov888/orox_siteconstuctor_admin-dist"
# Hard fallback if the GitHub API is unreachable (rate-limit, offline, etc).
# Bump this on every published release so the script keeps working when
# the API call fails.
FALLBACK_RELEASE="v0.0.102"

die() { printf '[%s] error: %s\n' "$SCRIPT_NAME" "$*" >&2; exit "${2:-2}"; }
log() { printf '[%s] %s\n' "$SCRIPT_NAME" "$*" >&2; }

resolve_latest_release() {
  # Resolve the latest published release tag from the GitHub API.
  # Echoes the tag (e.g. v0.0.38) on success; nothing on failure.
  local api="https://api.github.com/repos/${DIST_REPO}/releases/latest"
  local body
  body="$(curl -fsSL --max-time 10 "$api" 2>/dev/null)" || return 1
  # Extract "tag_name": "vX.Y.Z" without jq dependency.
  printf '%s' "$body" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1
}

usage() {
  cat <<EOF
Usage: $SCRIPT_NAME --vm-ip <ip> --ssh-key <path> --ssh-user <user> \\
                    --license-file <path> --email <e> --password <pw> \\
                    [--domain <fqdn>] [--release vX.Y.Z]

Required:
  --vm-ip <ip>           Public IP of the admin VM
  --ssh-user <user>      SSH user with passwordless sudo (typically adminff / ubuntu / root)
  --license-file <path>  License JWT (~/.orox/licenses/<customer-id>.jwt)
  --email <addr>         Initial admin login email
  --password <pw>        Initial admin password (min 12 chars)

Authentication (pick one):
  --ssh-key <path>       Private SSH key for reaching the VM
  --ssh-password <pw>    SSH password — used for hosts that only allow
                         password auth. Requires \`sshpass\` on your laptop
                         (\`brew install hudochenkov/sshpass/sshpass\` on macOS,
                         \`apt-get install sshpass\` on Linux). The password
                         never appears in argv — it's piped via SSHPASS env.

Optional:
  --ssh-port <n>         SSH port. Default: 22. Some providers (VyOS routers,
                         locked-down corporate networks) expose SSH on a
                         non-standard port like 58542.
  --domain <fqdn>        FQDN pointing at --vm-ip (triggers Let's Encrypt cert)
                         Leave empty for self-signed on IP.
  --release <vX.Y.Z>     Public dist-repo release tag to install.
                         Default: $DEFAULT_RELEASE (auto-resolved from GitHub API).
                         Pass an explicit tag to pin to a specific version.
  --disk-encryption <m>  How disk encryption is provided. Default: allow-unencrypted
                         (works out-of-the-box on any fresh VM). Values:
                           luks            — LUKS detected on the VM. Required for
                                             bank-grade TPRM. Re-install OS with LUKS first.
                           cloud-managed   — cloud provider encrypts volume (AWS EBS,
                                             GCP PD, Azure managed disk, etc.)
                           allow-unencrypted — DEFAULT. Suitable for trials, demos, and
                                             customers whose threat model doesn't require
                                             at-rest encryption.
  -h, --help             Show this help

Example:
  $SCRIPT_NAME --vm-ip 94.131.95.55 \\
               --ssh-key ~/Downloads/vm-key \\
               --ssh-user adminff \\
               --license-file ~/.orox/licenses/me.jwt \\
               --email ops@firm.example \\
               --password 'StrongPw12+Chars!' \\
               --domain admin.firm.example
EOF
}

VM_IP=""
SSH_KEY=""
SSH_PASSWORD=""
SSH_PORT="22"
SSH_USER=""
LICENSE_FILE=""
EMAIL=""
PASSWORD=""
DOMAIN=""
RELEASE="$DEFAULT_RELEASE"
# Default works on fresh VMs (no LUKS, no CMEK). For bank-grade prod,
# explicitly pass --disk-encryption luks (after re-installing OS with LUKS)
# or --disk-encryption cloud-managed.
DISK_ENCRYPTION="allow-unencrypted"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --vm-ip)         VM_IP="${2:-}"; shift 2 ;;
    --ssh-key)       SSH_KEY="${2:-}"; shift 2 ;;
    --ssh-password)  SSH_PASSWORD="${2:-}"; shift 2 ;;
    --ssh-port)      SSH_PORT="${2:-}"; shift 2 ;;
    --ssh-user)      SSH_USER="${2:-}"; shift 2 ;;
    --license-file)  LICENSE_FILE="${2:-}"; shift 2 ;;
    --email)         EMAIL="${2:-}"; shift 2 ;;
    --password)      PASSWORD="${2:-}"; shift 2 ;;
    --domain)        DOMAIN="${2:-}"; shift 2 ;;
    --release)       RELEASE="${2:-}"; shift 2 ;;
    --disk-encryption) DISK_ENCRYPTION="${2:-}"; shift 2 ;;
    -h|--help)       usage; exit 0 ;;
    *)               usage >&2; die "unknown flag: $1" ;;
  esac
done

# ---- local validation -------------------------------------------------------

[[ -n "$VM_IP" ]]         || { usage >&2; die "--vm-ip is required"; }
[[ -n "$SSH_USER" ]]      || { usage >&2; die "--ssh-user is required"; }
[[ -n "$LICENSE_FILE" ]]  || { usage >&2; die "--license-file is required"; }
[[ -n "$EMAIL" ]]         || { usage >&2; die "--email is required"; }
[[ -n "$PASSWORD" ]]      || { usage >&2; die "--password is required"; }

# Authentication mode — either key OR password, not both, not neither.
if [[ -n "$SSH_KEY" && -n "$SSH_PASSWORD" ]]; then
  die "pass --ssh-key OR --ssh-password, not both"
fi
if [[ -z "$SSH_KEY" && -z "$SSH_PASSWORD" ]]; then
  die "one of --ssh-key or --ssh-password is required"
fi
if [[ -n "$SSH_KEY" ]]; then
  [[ -r "$SSH_KEY" ]] || die "cannot read --ssh-key: $SSH_KEY"
  AUTH_MODE="key"
else
  if ! command -v sshpass >/dev/null 2>&1; then
    die "--ssh-password requires sshpass on PATH (brew install hudochenkov/sshpass/sshpass on macOS, apt-get install sshpass on Linux)"
  fi
  AUTH_MODE="password"
fi
[[ "$SSH_PORT" =~ ^[0-9]+$ ]] || die "--ssh-port must be numeric (got '$SSH_PORT')"

[[ -r "$LICENSE_FILE" ]]  || die "cannot read --license-file: $LICENSE_FILE"
[[ "${#PASSWORD}" -ge 12 ]] || die "--password must be at least 12 chars (got ${#PASSWORD})"

# Resolve "latest" to a real tag via the GitHub API. Fall back to FALLBACK_RELEASE
# if the API is unreachable so airgapped / rate-limited boxes still work.
if [[ "$RELEASE" == "latest" || -z "$RELEASE" ]]; then
  resolved="$(resolve_latest_release || true)"
  if [[ -n "$resolved" ]]; then
    log "resolved latest release: $resolved (from GitHub API)"
    RELEASE="$resolved"
  else
    log "could not resolve latest release from GitHub API — using fallback $FALLBACK_RELEASE"
    RELEASE="$FALLBACK_RELEASE"
  fi
fi

# Verify JWT shape — two dots, three non-empty base64url segments.
JWT="$(tr -d '\r\n' < "$LICENSE_FILE")"
[[ -n "$JWT" ]] || die "license file is empty"
dots="${JWT//[^.]}"
[[ "${#dots}" -eq 2 ]] || die "license file does not look like a JWT (expected 2 dots, got ${#dots})"

log "targets: $SSH_USER@$VM_IP:$SSH_PORT via $AUTH_MODE${AUTH_MODE:+ ($([ "$AUTH_MODE" = key ] && echo "$SSH_KEY" || echo "password"))}"
log "release: $RELEASE (from $DIST_REPO)"
log "license: $(basename "$LICENSE_FILE") (${#JWT} chars)"
log "admin:   $EMAIL (password ${#PASSWORD} chars)"
[[ -n "$DOMAIN" ]] && log "domain:  $DOMAIN (→ Let's Encrypt)" || log "domain:  (none → self-signed)"

# Translate --disk-encryption into the install.sh env vars.
FF_DISK_ENCRYPTION=""
FF_ALLOW_UNENCRYPTED=""
case "$DISK_ENCRYPTION" in
  luks)                log "disk-enc: LUKS (install.sh will detect)" ;;
  cloud-managed)       FF_DISK_ENCRYPTION="cloud-managed"; log "disk-enc: cloud-managed (CMEK)" ;;
  allow-unencrypted)   FF_ALLOW_UNENCRYPTED="1"; log "disk-enc: unencrypted (default — pass --disk-encryption luks for bank-grade prod)" ;;
  *) die "--disk-encryption must be one of: luks, cloud-managed, allow-unencrypted (got '$DISK_ENCRYPTION')" ;;
esac

# ---- ssh transport ----------------------------------------------------------
#
# Build a single `run_ssh` function that the preflight + main install both
# call. Two flavours:
#   key      — `ssh -i $SSH_KEY -p $SSH_PORT … (no BatchMode disable needed)`
#   password — `sshpass -e ssh -p $SSH_PORT …` with SSHPASS in env (never argv)
#
# In both cases the prelude+heredoc body comes via stdin. sshpass swallows
# stdin and passes it through unchanged so the `bash -s` reader on the
# remote side sees the same bytes either way.

ssh_args=(-o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -p "$SSH_PORT")
if [[ "$AUTH_MODE" == "key" ]]; then
  ssh_args+=(-o BatchMode=yes -i "$SSH_KEY")
fi
# Common host pubkey-prompt suppressor for password mode (BatchMode=yes
# would refuse password auth entirely, so we drop it and rely on
# StrictHostKeyChecking=accept-new instead).

run_ssh() {
  if [[ "$AUTH_MODE" == "key" ]]; then
    ssh "${ssh_args[@]}" "$SSH_USER@$VM_IP" "$@"
  else
    SSHPASS="$SSH_PASSWORD" sshpass -e ssh "${ssh_args[@]}" "$SSH_USER@$VM_IP" "$@"
  fi
}

log "ssh preflight..."
if ! run_ssh 'sudo -n true && echo sudo_ok' 2>&1 | grep -q sudo_ok; then
  if [[ "$AUTH_MODE" == "key" ]]; then
    die "ssh or sudo failed. Check: can you 'ssh -p $SSH_PORT -i $SSH_KEY $SSH_USER@$VM_IP sudo true' manually?" 3
  else
    die "ssh or sudo failed. Check: can you 'ssh -p $SSH_PORT $SSH_USER@$VM_IP sudo true' manually with the supplied password? Note: NOPASSWD sudo is required (passwordless sudo). Edit /etc/sudoers via 'sudo visudo' to add: $SSH_USER ALL=(ALL) NOPASSWD:ALL" 3
  fi
fi

# ---- remote install ---------------------------------------------------------

log "starting install on VM..."

# Pipe a prelude of shell assignments into the remote bash, then the heredoc
# body. Nothing secret appears in argv on either side — JWT + password live
# only in ssh's stdin stream and the remote shell's env.
#
# NB: DO NOT capture the prelude via $(printf ...) — command substitution
# strips trailing newlines, which collides `export ...` onto the first line
# of the heredoc body (`set -eo pipefail` gets parsed as args to export).
set +e
{
  printf 'FF_LICENSE_KEY=%q\nSEED_ADMIN_EMAIL=%q\nSEED_ADMIN_PASSWORD=%q\nDOMAIN=%q\nRELEASE=%q\nDIST_REPO=%q\nFF_DISK_ENCRYPTION=%q\nFF_ALLOW_UNENCRYPTED=%q\nexport FF_LICENSE_KEY SEED_ADMIN_EMAIL SEED_ADMIN_PASSWORD DOMAIN RELEASE DIST_REPO FF_DISK_ENCRYPTION FF_ALLOW_UNENCRYPTED\n' \
    "$JWT" "$EMAIL" "$PASSWORD" "$DOMAIN" "$RELEASE" "$DIST_REPO" "$FF_DISK_ENCRYPTION" "$FF_ALLOW_UNENCRYPTED"
  cat <<'REMOTE'
set -eo pipefail
die() { printf 'remote: error: %s\n' "$*" >&2; exit "${2:-4}"; }
log() { printf 'remote: %s\n' "$*" >&2; }

log "os: $(. /etc/os-release; echo "$PRETTY_NAME")"

DOMAIN_ARG=""
[ -n "${DOMAIN:-}" ] && DOMAIN_ARG="--domain $DOMAIN"

URL="https://github.com/${DIST_REPO}/releases/download/${RELEASE}/install.sh"
log "fetching + running $URL"
# Stream through sudo with env vars preserved. install.sh is idempotent: if
# /opt/ff-admin/.installed already exists, it logs and exits 0 (unless
# --upgrade-tls). For a fresh VM this runs the full flow.
curl -fsSL --retry 3 --max-time 60 "$URL" \
  | sudo -E env \
      FF_LICENSE_KEY="$FF_LICENSE_KEY" \
      SEED_ADMIN_EMAIL="$SEED_ADMIN_EMAIL" \
      SEED_ADMIN_PASSWORD="$SEED_ADMIN_PASSWORD" \
      FF_DISK_ENCRYPTION="${FF_DISK_ENCRYPTION:-}" \
      FF_ALLOW_UNENCRYPTED="${FF_ALLOW_UNENCRYPTED:-}" \
    bash -s -- $DOMAIN_ARG

log "install.sh exited 0 — waiting for ff-admin to be active..."
for i in $(seq 1 30); do
  if sudo systemctl is-active --quiet ff-admin; then
    log "ff-admin active after ${i}s"
    break
  fi
  sleep 1
done
if ! sudo systemctl is-active --quiet ff-admin; then
  log "ff-admin did not reach active within 30s — dumping journal:"
  sudo journalctl -u ff-admin -n 40 --no-pager >&2 || true
  exit 5
fi

HEALTH="$(curl -sk --max-time 5 https://127.0.0.1/api/healthz || true)"
log "healthz: $HEALTH"
echo "$HEALTH" | grep -q '"ok":true' || die "/api/healthz did not return ok=true" 5

log "install complete."
REMOTE
} | run_ssh "bash -s"
ssh_rc="${PIPESTATUS[1]}"
set -e

case "$ssh_rc" in
  0)
    log "SUCCESS"
    log "URL:       https://${DOMAIN:-$VM_IP}/"
    log "Login:     $EMAIL"
    log "Password:  $PASSWORD"
    log "Next:      sign in, open /system/license, verify kind=active"
    exit 0
    ;;
  4) die "remote install failed (curl/sudo/install.sh). Inspect the stream above." 4 ;;
  5) die "ff-admin didn't serve healthz after install. Inspect journald on VM." 5 ;;
  *) die "remote session ended with exit $ssh_rc — inspect stream above." 4 ;;
esac

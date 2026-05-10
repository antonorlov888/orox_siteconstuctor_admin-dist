#!/usr/bin/env bash
# set-license.sh — install or rotate a license JWT on a running admin VM.
#
# Writes the JWT to /etc/ff-admin/license.key (0400, ffadmin-owned),
# normalises FF_LICENSE_KEY="" in /opt/ff-admin/admin/.env, and restarts
# the ff-admin systemd unit. Keeps a timestamped backup of any prior
# license file so rollback is a single `mv` away.
#
# See Instructions/set_license_key.md (repo workspace root) for the
# narrative + manual walkthrough. This script is strictly the automation
# path for the same procedure.
#
# Usage:
#   set-license.sh --ssh adminff@<admin-vm-ip> --ssh-key ~/.ssh/id \
#                  --jwt-file ~/.orox/licenses/acme.jwt
#
# Exit codes:
#   0  — installed, ff-admin is active
#   2  — bad args / malformed JWT
#   3  — post-restart is-active check failed (see journald on VM)
#   4  — SSH / sudo failure on the VM

set -euo pipefail

SCRIPT_NAME="$(basename "$0")"

die() {
  printf '[%s] error: %s\n' "$SCRIPT_NAME" "$*" >&2
  exit "${2:-2}"
}

log() {
  printf '[%s] %s\n' "$SCRIPT_NAME" "$*" >&2
}

usage() {
  cat <<EOF
Usage: $SCRIPT_NAME --ssh <user@host> [--ssh-key <path>] <jwt-source>

Required:
  --ssh <user@host>     SSH target of the admin VM (user must be a sudoer)

JWT source (pick exactly one):
  --jwt <token>         JWT as a literal argument
  --jwt-file <path>     Read JWT from file
  --jwt-stdin           Read JWT from stdin

Optional:
  --ssh-key <path>      Private key for the SSH target
  --skip-verify         Don't wait for is-active after restart
  -h, --help            Show this message
EOF
}

SSH_TARGET=""
SSH_KEY=""
JWT=""
JWT_SOURCE=""
SKIP_VERIFY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --ssh) SSH_TARGET="${2:-}"; shift 2 ;;
    --ssh-key) SSH_KEY="${2:-}"; shift 2 ;;
    --jwt) [[ -n "$JWT_SOURCE" ]] && die "multiple --jwt* flags"; JWT="${2:-}"; JWT_SOURCE="arg"; shift 2 ;;
    --jwt-file)
      [[ -n "$JWT_SOURCE" ]] && die "multiple --jwt* flags"
      jwt_path="${2:-}"
      [[ -r "$jwt_path" ]] || die "cannot read --jwt-file: $jwt_path"
      JWT="$(tr -d '\r\n' < "$jwt_path")"
      JWT_SOURCE="file:$jwt_path"
      shift 2
      ;;
    --jwt-stdin)
      [[ -n "$JWT_SOURCE" ]] && die "multiple --jwt* flags"
      JWT="$(tr -d '\r\n')"
      JWT_SOURCE="stdin"
      shift
      ;;
    --skip-verify) SKIP_VERIFY=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; die "unknown flag: $1" ;;
  esac
done

[[ -n "$SSH_TARGET" ]] || { usage >&2; die "--ssh is required"; }
[[ -n "$JWT_SOURCE" ]] || { usage >&2; die "one of --jwt / --jwt-file / --jwt-stdin is required"; }
[[ -n "$JWT" ]] || die "JWT is empty (source: $JWT_SOURCE)"

# ---- validate JWT shape -----------------------------------------------------
# A JWT has exactly two dots and three non-empty base64url segments.
dots="${JWT//[^.]}"
[[ "${#dots}" -eq 2 ]] || die "malformed JWT: expected two dots, got ${#dots}"
IFS='.' read -r seg_h seg_p seg_s <<<"$JWT"
[[ -n "$seg_h" && -n "$seg_p" && -n "$seg_s" ]] || die "malformed JWT: empty segment"

# ---- decode + summarise payload (informational, no signature check) ---------
b64url_decode() {
  local s="$1"
  s="${s//-/+}"
  s="${s//_//}"
  while (( ${#s} % 4 )); do s="${s}="; done
  printf '%s' "$s" | base64 -d 2>/dev/null
}

payload_json="$(b64url_decode "$seg_p")" || die "JWT payload is not base64url"
[[ -n "$payload_json" ]] || die "JWT payload decodes to empty"

# Use python3 for JSON — available on macOS + every modern Linux.
if command -v python3 >/dev/null 2>&1; then
  FF_PAYLOAD_JSON="$payload_json" python3 >&2 <<'PY' || die "JWT payload is not valid JSON / claims mismatch"
import json, os, sys, datetime as dt
p = json.loads(os.environ['FF_PAYLOAD_JSON'])
required = ['iss', 'aud', 'sub', 'exp', 'license_id', 'customer_name',
            'max_hosts', 'max_admin_users']
missing = [k for k in required if k not in p]
if missing:
    print(f"payload missing required claims: {missing}", file=sys.stderr); sys.exit(2)
if p['iss'] != 'orox-admin-licensor':
    print(f"wrong iss: {p['iss']}", file=sys.stderr); sys.exit(2)
if p['aud'] != 'orox-admin':
    print(f"wrong aud: {p['aud']}", file=sys.stderr); sys.exit(2)
exp = dt.datetime.fromtimestamp(p['exp'], tz=dt.timezone.utc)
now = dt.datetime.now(tz=dt.timezone.utc)
days = (exp - now).total_seconds() / 86400
print("--- license summary (unverified; signature check happens on VM) ---")
print(f"  license_id      : {p['license_id']}")
print(f"  customer        : {p['customer_name']}  ({p['sub']})")
print(f"  max hosts       : {p['max_hosts']}")
print(f"  max admin users : {p['max_admin_users']}")
print(f"  support tier    : {p.get('support_tier', 'none')}")
print(f"  features        : {','.join(p.get('features', [])) or '(none)'}")
print(f"  expires         : {exp.isoformat()}  ({days:+.1f} days from now)")
print("-------------------------------------------------------------------")
PY
else
  log "python3 not found — skipping payload summary"
fi

# ---- build SSH command ------------------------------------------------------
ssh_args=(-o StrictHostKeyChecking=accept-new -o BatchMode=yes)
[[ -n "$SSH_KEY" ]] && ssh_args+=(-i "$SSH_KEY")

log "ssh target: $SSH_TARGET"
log "installing license on VM…"

# The remote script receives its config (JWT, flags) as shell assignments
# prepended to the heredoc body, so nothing secret appears in argv on either
# side — the JWT lives only in ssh's stdin stream and the remote shell's env.
# NB: `$(...)` strips trailing newlines, so emit the prelude via printf
# directly into the pipe to preserve the newline before the heredoc body.
set +e
{
  printf 'FF_REMOTE_JWT=%q\nSKIP_VERIFY=%q\nexport FF_REMOTE_JWT SKIP_VERIFY\n' \
    "$JWT" "$SKIP_VERIFY"
  cat <<'REMOTE'

set -euo pipefail

die() { printf 'remote: error: %s\n' "$*" >&2; exit "${2:-4}"; }
log() { printf 'remote: %s\n' "$*" >&2; }

[[ -n "${FF_REMOTE_JWT:-}" ]] || die "FF_REMOTE_JWT not received over SSH"

# Re-validate on the remote — trust but verify.
dots="${FF_REMOTE_JWT//[^.]}"
[[ "${#dots}" -eq 2 ]] || die "malformed JWT on remote"

LICENSE_FILE="/etc/ff-admin/license.key"
ENV_FILE="/opt/ff-admin/admin/.env"
UNIT="ff-admin"
SERVICE_USER="ffadmin"

sudo -n true 2>/dev/null || die "passwordless sudo required for $SERVICE_USER"

# 1. Backup existing license file (if any). Use sudo for the existence test
#    too — /etc/ff-admin is 0750 ffadmin:ffadmin so an SSH-as-adminff shell
#    can't read it without sudo.
if sudo test -f "$LICENSE_FILE"; then
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  backup="${LICENSE_FILE}.bak.${ts}"
  sudo cp -a "$LICENSE_FILE" "$backup"
  log "backed up prior key → $backup"
  echo "BACKUP=$backup"
else
  log "no prior license file — nothing to back up"
  echo "BACKUP="
fi

# 2. Atomic write of new file.
printf '%s\n' "$FF_REMOTE_JWT" \
  | sudo install -m 0400 -o "$SERVICE_USER" -g "$SERVICE_USER" \
      /dev/stdin "${LICENSE_FILE}.new"
sudo mv "${LICENSE_FILE}.new" "$LICENSE_FILE"
# stat works under sudo; `wc -c < file` opens the file under the CURRENT
# shell user (not sudo), so use stat to avoid a spurious perm-denied log line.
bytes="$(sudo stat -c %s "$LICENSE_FILE" 2>/dev/null || echo '?')"
log "wrote $LICENSE_FILE ($bytes bytes)"

# 3. Normalise FF_LICENSE_KEY in .env so the file is the source of truth.
if [[ -f "$ENV_FILE" ]]; then
  if sudo grep -q '^FF_LICENSE_KEY=' "$ENV_FILE"; then
    sudo sed -i 's|^FF_LICENSE_KEY=.*$|FF_LICENSE_KEY=""|' "$ENV_FILE"
    log "normalised FF_LICENSE_KEY=\"\" in $ENV_FILE"
  else
    log "FF_LICENSE_KEY not in $ENV_FILE — leaving as is"
  fi
else
  log "warning: $ENV_FILE not found (is this a working install?)"
fi

# 4. Restart service.
sudo systemctl restart "$UNIT"
log "restarted $UNIT"

# 5. Wait up to 20s for is-active.
if [[ "${SKIP_VERIFY:-0}" != "1" ]]; then
  for i in $(seq 1 20); do
    if sudo systemctl is-active --quiet "$UNIT"; then
      log "$UNIT is active (after ${i}s)"
      echo "STATUS=active"
      exit 0
    fi
    sleep 1
  done
  log "$UNIT failed to reach is-active after 20s — dumping journald:"
  sudo journalctl -u "$UNIT" -n 80 --no-pager >&2 || true
  echo "STATUS=inactive"
  exit 3
else
  log "--skip-verify set; not waiting for is-active"
  echo "STATUS=unchecked"
  exit 0
fi
REMOTE
} | ssh "${ssh_args[@]}" "$SSH_TARGET" "bash -s"
ssh_rc="${PIPESTATUS[1]}"
set -e

if [[ "$ssh_rc" -eq 0 ]]; then
  log "license installed successfully"
  exit 0
elif [[ "$ssh_rc" -eq 3 ]]; then
  die "ff-admin did not reach is-active — see journald on VM. Backup left at license.key.bak.* for rollback." 3
else
  die "remote install failed (ssh exit $ssh_rc)" 4
fi

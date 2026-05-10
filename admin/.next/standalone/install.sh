#!/usr/bin/env bash
# shellcheck disable=SC2174,SC2155
#
# SPV admin installer — run as root on a fresh Ubuntu 22.04+ VM.
#
# v0.1.0 (Plan C) — per-customer baked tarball.
#   Built for: public-trial
#   Release tag: v0.0.130
# These placeholders are substituted by the release-per-customer.yml workflow
# before the tarball is signed. A leaked install.sh in the wild is grep'd
# for `Built for:` to identify the source customer.
RELEASE_CUSTOMER_ID="public-trial"
RELEASE_TAG="v0.0.130"
export RELEASE_CUSTOMER_ID RELEASE_TAG
#
# This script is idempotent: re-running it is safe and skips finished steps.
#
# RELEASE PROCESS (Phase 1):
#   1. Tag this repo as vX.Y.Z.
#   2. Compute:  sha256sum install.sh  -> 64-char hex.
#   3. Paste that hex into EXPECTED_SHA256 below on the tag commit.
#   4. README's curl snippet MUST pin the same tag.
#   The self-check below compares the running script's SHA-256 against the
#   baked-in constant. Mismatch aborts the install.

set -euo pipefail

# v0.0.54 — silence perl/locale warnings on minimal Ubuntu cloud images.
# Same spam pattern visible in customer install logs:
#   perl: warning: Setting locale failed.
#   locale: Cannot set LC_CTYPE to default locale: No such file or directory
# Forcing C.UTF-8 (always present on Ubuntu 22.04+) silences postinst noise
# and lets real errors surface. DEBIAN_FRONTEND prevents dpkg-reconfigure
# from trying to open a dialog over the SSH-stream stdin.
export LC_ALL=C.UTF-8 LANG=C.UTF-8 DEBIAN_FRONTEND=noninteractive

# v0.0.67 — quieter `apt-get install`. Drops dpkg "Reading database..."
# progress (which `-qq` alone doesn't suppress), Python 3.12 SyntaxWarnings
# from packages whose post-install runs test code (fail2ban 1.0.2), and a
# few other noisy-but-cosmetic lines. Real errors still surface — the
# caller checks `dpkg -s <pkg>` afterwards.
#
# v0.0.68: extended the filter to swallow the indented context lines that
# follow a SyntaxWarning header (the actual offending source line, which
# is multi-line and starts with whitespace). awk maintains a "skip mode"
# state that engages on a SyntaxWarning header and disengages at the next
# line that does NOT start with whitespace AND is not part of a continuing
# warning, so genuine apt errors (which start at column 0) still pass.
apt_install_quiet() {
  apt-get install -y -qq \
    -o Dpkg::Use-Pty=0 \
    -o Dpkg::Progress-Fancy=0 \
    -o APT::Status-Fd=- \
    "$@" 2>&1 \
    | awk '
        /SyntaxWarning|^\/usr\/lib\/python3.*SyntaxWarning/ { skip=1; next }
        skip==1 && /^[[:space:]]/ { next }
        skip==1 { skip=0 }
        /Reading database/ || /^\(Reading database/ { next }
        { print }
      ' \
    || true
}

readonly REPO_URL_PUBLIC="https://github.com/antonorlov888/ff_webpage_constuctor_admin.git"
readonly INSTALL_DIR="/opt/ff-admin"
# Admin app lives in the admin/ subdir of the monorepo after clone.
readonly APP_DIR="/opt/ff-admin/admin"
readonly SERVICE_USER="ffadmin"
readonly DB_NAME="ff_admin"
readonly DB_USER="ffadmin"
readonly NEXT_PORT=3000
readonly NGINX_CONF_NAME="ff-admin.conf"

# F-06: optional HTTPS on admin. Pass `--domain <fqdn>` to request a Let's
# Encrypt cert.
#
# Stage 2 (v0.2.0): HTTPS is MANDATORY. `--https-mode` selects the cert path:
#   letsencrypt  (default when --domain is given) — certbot --nginx
#   selfsigned   (default when no --domain)      — local openssl cert
#   none         (explicit opt-out, dev only)    — plain HTTP (legacy behaviour)
#
# `--upgrade-tls` short-circuits everything past the TLS/nginx steps so an
# IP-only install (selfsigned) can be migrated to a real domain+cert without
# touching /opt/ff-admin/.installed.
ADMIN_DOMAIN=""
HTTPS_MODE=""
UPGRADE_TLS=0
# P1.12 — air-gap install path. When set, install.sh expects the airgap
# tarball to contain pre-resolved node_modules, the Node 20 binary, and all
# required apt debs. Skips every outbound HTTPS call (NodeSource, GitHub
# release, Let's Encrypt). Customer must supply their own TLS cert via
# --tls-cert/--tls-key OR pass --https-mode=none for HTTP-only deployment.
OFFLINE_TARBALL=""
TLS_CERT=""
TLS_KEY=""
APT_MIRROR=""
# v0.0.33 — opt-in nginx hardening for customers fronting WECO with
# Cloudflare. SCOPE NOTE: WECO does NOT include or operate a CDN/WAF.
# This flag only adjusts nginx so logs + audit show real client IPs
# (CF-Connecting-IP) instead of Cloudflare proxy IPs. The customer
# signs the Cloudflare contract; vendor's role ends here.
ENABLE_CLOUDFLARE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)
      ADMIN_DOMAIN="${2:-}"
      if [[ -z "$ADMIN_DOMAIN" ]]; then echo "--domain requires a value" >&2; exit 2; fi
      shift 2
      ;;
    --domain=*)
      ADMIN_DOMAIN="${1#--domain=}"
      shift
      ;;
    --https-mode)
      HTTPS_MODE="${2:-}"
      if [[ -z "$HTTPS_MODE" ]]; then echo "--https-mode requires a value" >&2; exit 2; fi
      shift 2
      ;;
    --https-mode=*)
      HTTPS_MODE="${1#--https-mode=}"
      shift
      ;;
    --upgrade-tls)
      UPGRADE_TLS=1
      shift
      ;;
    --offline)
      OFFLINE_TARBALL="${2:-}"
      if [[ -z "$OFFLINE_TARBALL" ]]; then echo "--offline requires a path to an airgap tarball" >&2; exit 2; fi
      shift 2
      ;;
    --offline=*)
      OFFLINE_TARBALL="${1#--offline=}"
      shift
      ;;
    --tls-cert)
      TLS_CERT="${2:-}"; shift 2 ;;
    --tls-cert=*)
      TLS_CERT="${1#--tls-cert=}"; shift ;;
    --tls-key)
      TLS_KEY="${2:-}"; shift 2 ;;
    --tls-key=*)
      TLS_KEY="${1#--tls-key=}"; shift ;;
    --apt-mirror)
      APT_MIRROR="${2:-}"; shift 2 ;;
    --apt-mirror=*)
      APT_MIRROR="${1#--apt-mirror=}"; shift ;;
    --cloudflare)
      ENABLE_CLOUDFLARE=1; shift ;;
    *)
      echo "[install] unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

# P1.12: validate airgap inputs upfront so we fail fast instead of mid-install.
if [[ -n "$OFFLINE_TARBALL" ]]; then
  [[ -r "$OFFLINE_TARBALL" ]] || { echo "[install] --offline tarball not readable: $OFFLINE_TARBALL" >&2; exit 2; }
  # In airgap mode, certbot --nginx won't reach Let's Encrypt. Operator must
  # either provide their own cert OR use --https-mode=selfsigned/none.
  if [[ "$HTTPS_MODE" == "letsencrypt" ]] || { [[ -z "$HTTPS_MODE" ]] && [[ -n "$ADMIN_DOMAIN" ]]; }; then
    if [[ -z "$TLS_CERT" || -z "$TLS_KEY" ]]; then
      echo "[install] --offline + Let's Encrypt requires either --tls-cert+--tls-key (operator-supplied) or --https-mode=selfsigned/none." >&2
      exit 2
    fi
    HTTPS_MODE="provided"   # synthetic mode: install_https() will copy operator cert/key into nginx
  fi
  if [[ -n "$TLS_CERT" ]]; then
    [[ -r "$TLS_CERT" ]] || { echo "[install] --tls-cert not readable: $TLS_CERT" >&2; exit 2; }
    [[ -r "$TLS_KEY"  ]] || { echo "[install] --tls-key  not readable: $TLS_KEY"  >&2; exit 2; }
  fi
fi
# Strict FQDN validation — matches vms/ff-certbot and vms/host-api nginx.ts.
if [[ -n "$ADMIN_DOMAIN" ]]; then
  if ! [[ "$ADMIN_DOMAIN" =~ ^(([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)\.)+[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$ ]]; then
    echo "[install] --domain value is not a valid FQDN: $ADMIN_DOMAIN" >&2
    exit 2
  fi
fi
# Default HTTPS_MODE if not explicitly set.
if [[ -z "$HTTPS_MODE" ]]; then
  if [[ -n "$ADMIN_DOMAIN" ]]; then HTTPS_MODE="letsencrypt"; else HTTPS_MODE="selfsigned"; fi
fi
case "$HTTPS_MODE" in
  letsencrypt|selfsigned|none|provided) ;;
  *) echo "[install] --https-mode must be one of: letsencrypt, selfsigned, none, provided (got: $HTTPS_MODE)" >&2; exit 2 ;;
esac
if [[ "$HTTPS_MODE" == "letsencrypt" && -z "$ADMIN_DOMAIN" ]]; then
  echo "[install] --https-mode=letsencrypt requires --domain <fqdn>" >&2
  exit 2
fi

# ----- release-time placeholders ---------------------------------------------
# All five are substituted by .github/workflows/release.yml at tag-push time.
# Left as literal placeholder strings on the source branch so the repo file
# itself carries no hash we'd have to rebase.
#
#   EXPECTED_SHA256       — sha256 of THIS script AFTER substitutions. Script
#                           self-checks against it.
#   TARBALL_SHA256        — sha256 of the ff-admin-<TAG>.tar.gz release asset.
#   RELEASE_TAG           — vX.Y.Z that this install.sh was published under.
#   DIST_REPO             — owner/repo that owns the customer-facing Releases.
#   EXPECTED_COMMIT       — dev-repo commit SHA this tag points at (host
#                           self-update F-04 gate compares against this).
#
# All three are PLACEHOLDER_* strings in the repo and real values only in the
# install.sh asset attached to a Release on the dist repo.
# P0.7: Width-locked placeholders. Each PLACEHOLDER below is exactly the same
# byte width as the value it gets substituted with at release time, so the
# release.yml `sed` step does not change the file's byte length and the
# self_check SHA-256 stays valid after substitution.
#   - INSTALL_SHA256 / TARBALL_SHA256: 64 hex chars
#   - EXPECTED_COMMIT:                 40 hex chars (git sha)
# RELEASE_TAG and DIST_REPO are not size-sensitive (they are read as strings,
# never hashed against), so we keep them as-is and let the substitution
# change the file size — but since INSTALL_SHA is computed AFTER all four
# other substitutions in release.yml, the final file's SHA still matches.
readonly EXPECTED_SHA256="PLACEHOLDER_INSTALL_SHA256_PADXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
readonly TARBALL_SHA256="PLACEHOLDER_TARBALL_SHA256_PADXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
readonly RELEASE_TAG="PLACEHOLDER_RELEASE_TAG"
readonly DIST_REPO="PLACEHOLDER_DIST_REPO"
readonly EXPECTED_COMMIT="PLACEHOLDER_EXPECTED_COMMIT_PADXXXXXXXXX"

# minisign public key, pasted here so operators see it in plaintext and can
# cross-check against the README / release notes before trusting the tarball.
# Regenerate (once, offline) with:
#   minisign -G -s ~/.orox/minisign.sec -p ~/.orox/minisign.pub
# then paste the single-line contents of minisign.pub below. The private key
# goes into the GitHub Actions secret MINISIGN_SECRET_KEY on the dev repo and
# is NEVER committed anywhere.
readonly MINISIGN_PUBLIC_KEY="RWQHQhnHIdSeftw6PLpDHYqFQRzDvTslvKw5mluIjFjyYfwumLT+9siX"

log() { printf "\033[1;34m[install]\033[0m %s\n" "$*"; }
die() { printf "\033[1;31m[install]\033[0m %s\n" "$*" >&2; exit 1; }

require_root() {
  if [[ $EUID -ne 0 ]]; then die "must be run as root (sudo)"; fi
}

self_check() {
  local self="${BASH_SOURCE[0]}"
  if [[ ! -f "$self" ]]; then
    log "self-check skipped (script piped via stdin)"
    return 0
  fi

  # F-09 hardening (P0.5): On a real tagged release (RELEASE_TAG is set to a
  # vX.Y.Z value, not a placeholder), the FF_ALLOW_UNVERIFIED escape is
  # **never** honoured. Bypassing integrity verification on a customer-facing
  # build would defeat the entire signed-release model. The escape exists
  # solely for developers running install.sh from a working copy.
  if [[ "${RELEASE_TAG:-PLACEHOLDER_RELEASE_TAG}" != PLACEHOLDER_* ]]; then
    if [[ "${FF_ALLOW_UNVERIFIED:-0}" == "1" ]]; then
      die "FF_ALLOW_UNVERIFIED=1 refused on tagged release ${RELEASE_TAG}. Verification is mandatory on signed builds. Remove the env var and re-run."
    fi
  fi

  # Glob match survives release-time `sed s|PLACEHOLDER_INSTALL_SHA256|<hex>|g`
  # because the target has no literal match for the glob pattern. Prior exact
  # match `== "PLACEHOLDER_INSTALL_SHA256"` got rewritten to `== "<hex>"` in
  # released install.sh and always evaluated true, which broke the real
  # hash-comparison path below.
  if [[ "$EXPECTED_SHA256" == PLACEHOLDER_* ]]; then
    # F-09: placeholder mode is developer-only. CI/operators MUST either build
    # from a tagged release (where EXPECTED_SHA256 is baked in) or explicitly
    # opt out with FF_ALLOW_UNVERIFIED=1. This prevents a drive-by
    # `curl ... | sudo bash` against an unreleased commit with no integrity.
    if [[ "${FF_ALLOW_UNVERIFIED:-0}" != "1" ]]; then
      die "install.sh has a placeholder SHA256 (unreleased build). Refuse to run. Re-run with FF_ALLOW_UNVERIFIED=1 to override (development only — this flag is rejected on tagged releases)."
    fi
    log "self-check: placeholder SHA accepted via FF_ALLOW_UNVERIFIED=1 (development build)"
    return 0
  fi
  # P0.7: SHA over the file with the EXPECTED_SHA256 line itself NEUTRALISED.
  # Otherwise we hit a chicken-and-egg: baking H = SHA(file) into the file
  # changes the file, so the new SHA is no longer H. By masking the value to
  # a fixed 64-char marker before hashing (both at release-time and at run-
  # time), we hash a STABLE byte stream that does not include the hash itself.
  local SHA_MASK='0000000000000000000000000000000000000000000000000000000000000000'
  local actual
  actual=$(sed "s|EXPECTED_SHA256=\"[0-9a-f]\\{64\\}\"|EXPECTED_SHA256=\"${SHA_MASK}\"|" "$self" \
           | sed "s|EXPECTED_SHA256=\"PLACEHOLDER_INSTALL_SHA256_PADX\\{34\\}\"|EXPECTED_SHA256=\"${SHA_MASK}\"|" \
           | sha256sum | awk '{print $1}')
  if [[ "$actual" != "$EXPECTED_SHA256" ]]; then
    die "install.sh SHA-256 mismatch (got $actual, want $EXPECTED_SHA256). Refuse to run."
  fi
  log "self-check: SHA-256 ok (release ${RELEASE_TAG:-unset})"
}

# ----- license enforcement ----------------------------------------------------
# Fail fast if the operator hasn't provided a license key. We don't verify the
# signature here (that happens at admin runtime via admin/src/lib/license.ts);
# we only assert presence and minimum shape so the installer doesn't complete
# a full build only to leave the admin in "license missing" state on first
# boot. Dev/CI can bypass with FF_ALLOW_NO_LICENSE=1.
require_license_key() {
  if [[ "${FF_ALLOW_NO_LICENSE:-0}" == "1" ]]; then
    # v0.0.130 — call out the runtime consequence so operators understand
    # what they're trading away. FF_SKIP_BOOT_REKEY=1 is also baked into
    # .env in the same code path (see generate_secrets) so the admin
    # actually boots; without it the Next.js instrumentation hook crashes
    # on every request hunting for a license JWT.
    log "license check skipped (FF_ALLOW_NO_LICENSE=1) — DEV ONLY"
    log "  .env will also carry FF_SKIP_BOOT_REKEY=1 so admin boots."
    log "  Host-create + every other paid-write call still requires a real license JWT."
    return 0
  fi
  if [[ -z "${FF_LICENSE_KEY:-}" ]]; then
    die "FF_LICENSE_KEY is not set. This is a commercial installation — obtain your license JWT from the welcome pack and re-run with FF_LICENSE_KEY=<jwt>. For dev/CI, set FF_ALLOW_NO_LICENSE=1."
  fi
  # A JWT has at least two dots (header.payload.signature). Reject obvious
  # typos before we waste 20 minutes of install time.
  local dots="${FF_LICENSE_KEY//[^.]}"
  if (( ${#dots} < 2 )); then
    die "FF_LICENSE_KEY does not look like a JWT (no dots). Check you pasted the full string including both dots."
  fi
  log "license key present (${#FF_LICENSE_KEY} chars)"
}

persist_license_key() {
  # Stash the license into /etc/ff-admin/license.key, mode 0400, owned by the
  # service user. admin/src/lib/license.ts falls back to this path if
  # FF_LICENSE_KEY is not in the process env (so systemd doesn't have to
  # ship it as EnvironmentFile=).
  if [[ -z "${FF_LICENSE_KEY:-}" ]]; then return 0; fi
  install -d -m 0750 -o "$SERVICE_USER" -g "$SERVICE_USER" /etc/ff-admin
  install -m 0400 -o "$SERVICE_USER" -g "$SERVICE_USER" /dev/stdin /etc/ff-admin/license.key <<<"$FF_LICENSE_KEY"
  log "license key persisted to /etc/ff-admin/license.key"
}

persist_release_config() {
  # Write the minisign public key and dist-repo slug to /etc/ff-admin/ so
  # update-admin.sh can verify and download future releases without these
  # values being re-embedded in every script. Key rotation is a matter of
  # re-running install.sh (or manual `install -m 0444 …` by the operator).
  install -d -m 0755 /etc/ff-admin
  if [[ "$MINISIGN_PUBLIC_KEY" != "RWR_REPLACE_AT_INITIAL_KEYGEN_REPLACE_AT_INITIAL_KEYGEN" ]]; then
    install -m 0444 /dev/stdin /etc/ff-admin/minisign.pub <<<"$MINISIGN_PUBLIC_KEY"
    log "minisign public key persisted to /etc/ff-admin/minisign.pub"
  fi
  # Glob match (PLACEHOLDER_*) survives the sed substitution in release.yml.
  # Exact-string match broke on every release because the sentinel got
  # rewritten into the real value, making the check always false.
  if [[ "$DIST_REPO" != PLACEHOLDER_* ]]; then
    install -m 0444 /dev/stdin /etc/ff-admin/dist-repo <<<"$DIST_REPO"
  fi
  if [[ "$EXPECTED_COMMIT" != PLACEHOLDER_* ]]; then
    install -m 0444 /dev/stdin /etc/ff-admin/release-commit <<<"$EXPECTED_COMMIT"
  fi
  if [[ "$RELEASE_TAG" != PLACEHOLDER_* ]]; then
    install -m 0444 /dev/stdin /etc/ff-admin/release-tag <<<"$RELEASE_TAG"
  elif [[ "${FF_INSTALL_LOCAL:-0}" == "1" ]]; then
    # v0.0.74 — synthesise a release-tag from the local source so /system/updates
    # has something to display (BUG-GUI-2). Format `local-<short-sha-of-bootstrap.sh>`
    # mirrors the .ff-commit synthetic for the same reason: two identical local
    # tarballs share an ID and the page no longer says "unknown".
    if [[ -f "$INSTALL_DIR/admin/package.json" ]]; then
      local pkg_ver
      pkg_ver=$(awk -F'"' '/"version"[[:space:]]*:/{print $4; exit}' "$INSTALL_DIR/admin/package.json")
      local bs_sha
      bs_sha=$(sha256sum "$INSTALL_DIR/vms/bootstrap.sh" 2>/dev/null | awk '{print substr($1,1,7)}')
      install -m 0444 /dev/stdin /etc/ff-admin/release-tag <<<"local-v${pkg_ver:-0.0.0}-${bs_sha:-unknown}"
      log "wrote synthetic release-tag: local-v${pkg_ver:-0.0.0}-${bs_sha:-unknown}"
    fi
  fi
}

# ----- tarball source fetch ---------------------------------------------------
# When release.yml has populated DIST_REPO + RELEASE_TAG + TARBALL_SHA256 we
# pull the signed tarball from the dist repo's Releases instead of git-cloning
# the (private) dev repo. Verification:
#   1. sha256 matches TARBALL_SHA256 constant
#   2. minisign signature verifies against MINISIGN_PUBLIC_KEY
# Both must pass before we extract. Falls back to git clone if any placeholder
# is unpatched (developer mode).
fetch_source_tarball() {
  # Glob match (PLACEHOLDER_*) survives release.yml's `sed -e
  # "s|PLACEHOLDER_RELEASE_TAG|${tag}|g"` — exact-string match previously
  # got rewritten into `== "v0.0.3"` on every release, making this guard
  # always true and forcing every customer install to fall through to the
  # private-repo clone (breaking the public install flow).
  if [[ "$RELEASE_TAG" == PLACEHOLDER_* ]] ||
     [[ "$DIST_REPO" == PLACEHOLDER_* ]] ||
     [[ "$TARBALL_SHA256" == PLACEHOLDER_* ]]; then
    return 1  # placeholders unpatched — caller falls back to git clone
  fi

  if [[ -f "$INSTALL_DIR/.installed" ]]; then
    # Already installed — fetch_source only runs from `update-admin.sh` when
    # upgrading; idempotency_marker would have exited before this.
    log "existing install present; tarball refresh handled by update-admin.sh"
    return 0
  fi

  local tmp
  tmp=$(mktemp -d)
  if [[ -n "$OFFLINE_TARBALL" ]]; then
    # P1.12 — air-gap: operator supplies the tarball + .minisig as one
    # combined payload. Layout inside OFFLINE_TARBALL:
    #   ff-admin-<TAG>.tar.gz, ff-admin-<TAG>.tar.gz.minisig, debs/ (apt)
    log "extracting airgap tarball: $OFFLINE_TARBALL"
    tar -C "$tmp" -xzf "$OFFLINE_TARBALL"
    cp "$tmp/ff-admin-${RELEASE_TAG}.tar.gz"          "$tmp/src.tar.gz"
    cp "$tmp/ff-admin-${RELEASE_TAG}.tar.gz.minisig"  "$tmp/src.tar.gz.minisig"
    [[ -d "$tmp/debs" ]] && export FF_AIRGAP_DEBS="$tmp/debs"
  else
    log "downloading release tarball ${RELEASE_TAG} from ${DIST_REPO}"
    DEBIAN_FRONTEND=noninteractive apt-get install -y minisign
    local url="https://github.com/${DIST_REPO}/releases/download/${RELEASE_TAG}/ff-admin-${RELEASE_TAG}.tar.gz"
    curl -fsSL --retry 3 --max-time 300 -o "$tmp/src.tar.gz" "$url"
    curl -fsSL --retry 3 --max-time 60  -o "$tmp/src.tar.gz.minisig" "${url}.minisig"
  fi

  local actual
  actual=$(sha256sum "$tmp/src.tar.gz" | awk '{print $1}')
  if [[ "$actual" != "$TARBALL_SHA256" ]]; then
    die "tarball SHA-256 mismatch (got $actual, want $TARBALL_SHA256). Refuse to extract."
  fi
  log "tarball sha256 ok"

  # minisign's -P form accepts a raw public key string.
  if ! minisign -V -P "$MINISIGN_PUBLIC_KEY" -m "$tmp/src.tar.gz" -x "$tmp/src.tar.gz.minisig"; then
    die "minisign signature verification failed. Tarball is not authentic."
  fi
  log "minisign signature ok"

  mkdir -p "$INSTALL_DIR"
  tar -C "$tmp" -xzf "$tmp/src.tar.gz"
  # Tarball layout:   ff-admin-<TAG>/admin/...   vms/... shared/...
  rsync -a --delete --exclude '.installed' --exclude '.env' \
    "$tmp/ff-admin-${RELEASE_TAG}/" "$INSTALL_DIR/"
  chown -R "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR"
  rm -rf "$tmp"
  log "source tree extracted to $INSTALL_DIR (no .git)"
  return 0
}

check_os() {
  . /etc/os-release || die "cannot read /etc/os-release"
  if [[ "$ID" != "ubuntu" ]]; then die "only Ubuntu is supported (found: $ID)"; fi
  local major="${VERSION_ID%%.*}"
  if (( major < 22 )); then die "Ubuntu >= 22.04 required (found: $VERSION_ID)"; fi
  log "OS: Ubuntu $VERSION_ID"
}

# v0.0.34 — bank-grade: full-disk encryption MUST be present.
# Detection cascade:
#   1. /proc/cmdline — LUKS via cryptsetup-initramfs sets `cryptdevice=` or
#      `rd.luks.uuid=`. dm-crypt rootfs sets `root=/dev/mapper/...`.
#   2. lsblk — any TYPE=crypt indicates an active dm-crypt mapper above /
#   3. /sys/block/dm-* exists — dm-crypt module loaded.
#   4. Cloud providers (AWS EC2 NitroEnclave EBS, GCP CMEK, Azure SSE) all
#      satisfy "encryption at rest" but expose no in-VM signal we can detect.
#      Customers on those clouds must set FF_DISK_ENCRYPTION=cloud-managed.
#
# To opt out (NOT recommended for production), set FF_ALLOW_UNENCRYPTED=1.
check_disk_encryption() {
  if [[ "${FF_ALLOW_UNENCRYPTED:-}" == "1" ]]; then
    log "FF_ALLOW_UNENCRYPTED=1 — skipping disk-encryption check (NOT recommended for production)"
    return 0
  fi
  if [[ "${FF_DISK_ENCRYPTION:-}" == "cloud-managed" ]]; then
    log "disk encryption: customer-attested cloud-managed (FF_DISK_ENCRYPTION=cloud-managed)"
    return 0
  fi
  if grep -qE 'cryptdevice=|rd\.luks\.|root=/dev/mapper/' /proc/cmdline 2>/dev/null; then
    log "disk encryption: LUKS detected via /proc/cmdline"
    return 0
  fi
  if command -v lsblk >/dev/null 2>&1 && lsblk -nro TYPE 2>/dev/null | grep -q '^crypt$'; then
    log "disk encryption: dm-crypt mapper detected via lsblk"
    return 0
  fi
  cat >&2 <<EOF
[install] FATAL: full-disk encryption not detected on this VM.

Bank-grade deployment requires LUKS at install time OR cloud-provider
encryption-at-rest with customer-managed keys (CMEK). Detected: none.

To proceed:
  1. Reinstall the OS with LUKS (recommended for bare-metal/Hetzner).
  2. Or, if your cloud provider encrypts the volume by default
     (AWS EBS, GCP PD, Azure managed disk), set:
         FF_DISK_ENCRYPTION=cloud-managed
     and re-run this script.
  3. Or, for local dev / non-production only:
         FF_ALLOW_UNENCRYPTED=1
     and re-run. DO NOT use this in production — bank TPRM will reject.

See docs/customer-hardening.md "Phase 0.1" for the full rationale.
EOF
  exit 2
}

idempotency_marker() {
  # Stage 2: `--upgrade-tls` skips this guard so a second run can rewrite the
  # nginx server block (e.g. selfsigned → letsencrypt) without needing to
  # remove /opt/ff-admin/.installed by hand.
  if [[ -f "$INSTALL_DIR/.installed" ]]; then
    if [[ "$UPGRADE_TLS" -eq 1 ]]; then
      log "$INSTALL_DIR/.installed present — --upgrade-tls mode, continuing into TLS/nginx steps only."
      return 0
    fi
    log "$INSTALL_DIR/.installed present — already installed. Exiting 0."
    exit 0
  fi
}

apt_prereqs() {
  log "installing apt packages"
  if [[ -n "${FF_AIRGAP_DEBS:-}" ]]; then
    # P1.12 — air-gap: install deb packages directly from the airgap bundle.
    # The bundle was extracted into $tmp/debs by airgap-mode tarball extract.
    # Order matters for dpkg dependency resolution: install deps first.
    log "airgap apt: using bundled debs from $FF_AIRGAP_DEBS (no apt update)"
    DEBIAN_FRONTEND=noninteractive dpkg -i "$FF_AIRGAP_DEBS"/*.deb || \
      DEBIAN_FRONTEND=noninteractive apt-get install -y --fix-broken
    return
  fi
  if [[ -n "$APT_MIRROR" ]]; then
    # Operator-supplied internal apt mirror — useful for limited-egress
    # environments that aren't fully air-gapped but won't talk to archive.ubuntu.com.
    log "using operator-supplied apt mirror: $APT_MIRROR"
    echo "deb $APT_MIRROR $(. /etc/os-release; echo "$VERSION_CODENAME") main universe" \
      > /etc/apt/sources.list.d/ff-operator.list
  fi
  # v0.0.65 — minimal cloud images sometimes ship with `universe` disabled,
  # which means postgresql + build-essential aren't in the apt index at all
  # and the install dies with "Package … has no installation candidate".
  # Enable universe explicitly before the main update; harmless when it's
  # already on. software-properties-common provides add-apt-repository on
  # Ubuntu 22.04 / 24.04 minimal images. Skipped under FF_AIRGAP_DEBS (no
  # network) and when an operator-supplied APT_MIRROR is set (operator owns
  # the components in the mirror line).
  if [[ -z "${APT_MIRROR:-}" ]]; then
    if ! command -v add-apt-repository >/dev/null 2>&1; then
      apt-get update -qq || true
      DEBIAN_FRONTEND=noninteractive apt-get install -y software-properties-common || true
    fi
    if command -v add-apt-repository >/dev/null 2>&1; then
      add-apt-repository -y universe || true
    fi
  fi
  apt-get update
  # v0.0.69: certbot + python3-certbot-nginx are now baseline. Pre-v0.0.69
  # only installed them inside install_certbot_admin() (the LE-cert branch),
  # so a self-signed install hit "/usr/bin/certbot: No such file or directory"
  # the first time the operator clicked "Attach domain" in the admin UI.
  # certbot is small (~1MB) and idempotent under reinstall, so always pull.
  DEBIAN_FRONTEND=noninteractive apt-get install -y \
    curl git nginx postgresql postgresql-contrib ca-certificates gnupg build-essential \
    certbot python3-certbot-nginx
}

install_node() {
  if command -v node >/dev/null 2>&1 && node --version | grep -q "^v20"; then
    log "node 20 already present: $(node --version)"
    return
  fi
  if [[ -n "${FF_AIRGAP_DEBS:-}" ]]; then
    # In air-gap mode, the bundled debs in $FF_AIRGAP_DEBS must include
    # nodejs from NodeSource (or Ubuntu native nodejs). dpkg already ran in
    # apt_prereqs(); just verify Node 20 is present.
    if ! (command -v node >/dev/null 2>&1 && node --version | grep -q "^v20"); then
      die "airgap: Node 20 missing. The airgap bundle must include nodejs_20.*.deb."
    fi
    log "airgap: using bundled Node $(node --version)"
    return
  fi
  log "installing Node.js 20 from NodeSource"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
}

create_user() {
  if ! id "$SERVICE_USER" >/dev/null 2>&1; then
    log "creating system user $SERVICE_USER"
    useradd --system --create-home --shell /bin/bash "$SERVICE_USER"
  fi
}

resolve_clone_url() {
  # The monorepo is currently private. Require GH_TOKEN unless the caller has
  # explicitly marked the repo as public via FF_REPO_PUBLIC=1.
  if [[ -n "${GH_TOKEN:-}" ]]; then
    # https://<token>@github.com/<owner>/<repo>.git
    echo "https://${GH_TOKEN}@github.com/antonorlov888/ff_webpage_constuctor_admin.git"
    return 0
  fi
  if [[ "${FF_REPO_PUBLIC:-0}" == "1" ]]; then
    echo "$REPO_URL_PUBLIC"
    return 0
  fi
  die "GH_TOKEN is not set and the monorepo is private. Re-run with: GH_TOKEN=<PAT> sudo -E bash install.sh  (or set FF_REPO_PUBLIC=1 if the repo has been made public)."
}

clone_or_update_repo() {
  local clone_url
  clone_url="$(resolve_clone_url)"
  if [[ -d "$INSTALL_DIR/.git" ]]; then
    log "updating existing checkout at $INSTALL_DIR"
    # Rewrite origin each run so a rotated GH_TOKEN is picked up.
    git -C "$INSTALL_DIR" remote set-url origin "$clone_url"
    git -C "$INSTALL_DIR" fetch --all --tags
  else
    log "cloning monorepo -> $INSTALL_DIR"
    git clone "$clone_url" "$INSTALL_DIR"
  fi
  # If invoked from a specific tag/branch checkout (FF_REF env var), switch to it.
  if [[ -n "${FF_REF:-}" ]]; then
    git -C "$INSTALL_DIR" checkout "$FF_REF"
  fi
  # Strip the token from the on-disk remote so it isn't left lying around.
  git -C "$INSTALL_DIR" remote set-url origin "$REPO_URL_PUBLIC" || true
  chown -R "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR"
}

prompt_admin_email() {
  # Echoes the chosen initial superuser email on stdout.
  # Priority: $SEED_ADMIN_EMAIL env → TTY prompt → default 'admin@local'.
  # Format: basic RFC-5322-ish sanity check. Used for login AND (when
  # --domain is supplied) falls through as the certbot registration email.
  local re='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
  if [[ -n "${SEED_ADMIN_EMAIL:-}" ]]; then
    # Accept admin@local without regex gate, same as the TTY prompt path —
    # offline / dev installs commonly use it and the regex's TLD rule rejects it.
    if [[ "$SEED_ADMIN_EMAIL" != "admin@local" ]] && ! [[ "$SEED_ADMIN_EMAIL" =~ $re ]]; then
      die "SEED_ADMIN_EMAIL is not a valid email: $SEED_ADMIN_EMAIL"
    fi
    printf '%s' "$SEED_ADMIN_EMAIL"
    return 0
  fi
  if [[ "${FF_NO_PASSWORD_PROMPT:-0}" != "1" ]] && [[ -r /dev/tty ]]; then
    local email
    while :; do
      printf '\n[install] choose initial superuser email (login identity) [admin@local]: ' > /dev/tty
      IFS= read -r email < /dev/tty
      email="${email,,}"  # lowercase — User.email is stored lowercase.
      if [[ -z "$email" ]]; then email="admin@local"; fi
      # Permit the local-only default without regex gate so offline installs
      # don't hit a pedantic tld rule.
      if [[ "$email" == "admin@local" ]] || [[ "$email" =~ $re ]]; then
        printf '%s' "$email"
        return 0
      fi
      printf '[install] not a valid email — try again.\n' > /dev/tty
    done
  fi
  printf '%s' 'admin@local'
}

prompt_admin_password() {
  # Sourced by generate_secrets. Echoes the chosen password on stdout.
  # Priority:
  #   1. $SEED_ADMIN_PASSWORD env — use as-is (unattended / CI / automation).
  #   2. Interactive TTY + not suppressed — prompt operator (confirm twice).
  #   3. Otherwise — generate random (current default for `curl … | bash`).
  local min_len=12
  if [[ -n "${SEED_ADMIN_PASSWORD:-}" ]]; then
    printf '%s' "$SEED_ADMIN_PASSWORD"
    return 0
  fi
  if [[ "${FF_NO_PASSWORD_PROMPT:-0}" != "1" ]] && [[ -r /dev/tty ]]; then
    local pw1 pw2
    while :; do
      printf '\n[install] choose initial admin password (min %d chars, hidden): ' "$min_len" > /dev/tty
      IFS= read -rs pw1 < /dev/tty; printf '\n' > /dev/tty
      if [[ "${#pw1}" -lt "$min_len" ]]; then
        printf '[install] password too short (%d/%d chars) — try again.\n' "${#pw1}" "$min_len" > /dev/tty
        continue
      fi
      printf '[install] confirm: ' > /dev/tty
      IFS= read -rs pw2 < /dev/tty; printf '\n' > /dev/tty
      if [[ "$pw1" != "$pw2" ]]; then
        printf '[install] passwords did not match — try again.\n' > /dev/tty
        continue
      fi
      printf '%s' "$pw1"
      return 0
    done
  fi
  # Fallback: random. Install summary prints it so the operator still gets it.
  openssl rand -base64 18 | tr -d '/+=' | cut -c1-20
}

generate_secrets() {
  # .env lives next to the admin app code, not at the repo root.
  local env_file="$APP_DIR/.env"
  if [[ -f "$env_file" ]]; then
    log ".env already exists; preserving secrets"
    # v0.0.130 — RELEASE_TAG and RELEASE_CUSTOMER_ID are baked at the top
    # of this script as `readonly`. On a re-run, `source "$env_file"` would
    # attempt to re-assign them and bash aborts with:
    #   .env: line N: RELEASE_TAG: readonly variable
    # That bricked every "Resume install" retry on a partially-installed
    # VM (the hardcore v0.0.128 verification on a fresh VM caught this
    # exact failure). Strip those two lines from the source-import via
    # a process substitution so the on-disk .env still contains them
    # (needed at admin runtime; instrumentation.ts reads RELEASE_TAG
    # from process.env at boot for healthz / audit / heartbeat).
    # shellcheck disable=SC1090
    source <(grep -vE '^[[:space:]]*(RELEASE_TAG|RELEASE_CUSTOMER_ID)=' "$env_file")
    if [[ -z "${SEED_ADMIN_PASSWORD:-}" ]]; then
      # Re-create a throwaway password file only if no existing creds file.
      SEED_ADMIN_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)
    fi
    return 0
  fi
  log "generating secrets"
  local master_secret
  master_secret=$(openssl rand -hex 32)
  local nextauth_secret
  nextauth_secret=$(openssl rand -hex 32)
  local db_password
  db_password=$(openssl rand -hex 24)
  local admin_email
  admin_email="$(prompt_admin_email)"
  local admin_password
  admin_password="$(prompt_admin_password)"
  # Defensive: seed-admin.ts enforces the same minimum, but fail fast if a
  # bad value sneaks through (e.g. empty env var).
  if [[ "${#admin_password}" -lt 12 ]]; then
    die "admin password resolved to fewer than 12 chars — abort"
  fi

  # Operator email forwarded to vms/bootstrap.sh on every host provision so
  # certbot registers Let's Encrypt to a real inbox, not admin@example.com.
  # Priority:
  #   1. admin@<ADMIN_DOMAIN>  — when the operator passed --domain (Let's
  #      Encrypt convention; mail is routed via the same domain they own).
  #   2. The seed admin email collected above ($admin_email) — when there's
  #      no admin domain (self-signed / IP-only deploys). This is always a
  #      real email because the installer just validated it via prompt or
  #      SEED_ADMIN_EMAIL env. Without this fallback, every IP-only install
  #      ended up with ADMIN_EMAIL="" in /opt/ff-admin/admin/.env, which
  #      provisioner.ts forwarded as empty and bootstrap.sh rejected with
  #      "ADMIN_EMAIL must be a real address (got: 'empty')" — bug shipped
  #      in v0.0.38, fixed in v0.0.40.
  local admin_email_default="${admin_email}"
  if [[ -n "$ADMIN_DOMAIN" ]]; then admin_email_default="admin@${ADMIN_DOMAIN}"; fi

  # Derive NEXTAUTH_URL.
  #   --domain <fqdn>    -> https://<fqdn>       (HTTPS provisioned by certbot)
  #   no domain, IP found -> http://<ip>         (best-effort; falls back below)
  #   neither available   -> http://localhost:${NEXT_PORT}
  # The "localhost" fallback is only right for local dev; we keep it so a
  # bare `sudo bash install.sh` in a docker container still produces a file
  # that doesn't hard-fail on startup, but we emit a visible warning.
  local nextauth_url="http://localhost:${NEXT_PORT}"
  # v0.0.47: pick the scheme to MATCH what nginx will serve. install.sh's
  # default is --https-mode=selfsigned (nginx serves :443 with a local
  # self-signed cert) when no --domain is provided. Pre-fix this branch
  # wrote http://<ip>; NextAuth then mismatched the cookie scheme against
  # the actual https request, so sign-out couldn't clear the session
  # cookie and the user appeared "stuck logged in" even after clicking
  # Sign out. Now: scheme follows HTTPS_MODE; only --https-mode=none
  # produces a plain-http NEXTAUTH_URL.
  local nextauth_scheme="https"
  if [[ "$HTTPS_MODE" == "none" ]]; then nextauth_scheme="http"; fi
  if [[ -n "$ADMIN_DOMAIN" ]]; then
    nextauth_url="${nextauth_scheme}://${ADMIN_DOMAIN}"
  else
    local public_ip
    public_ip=$(curl -fsSL --max-time 5 https://api.ipify.org 2>/dev/null || true)
    if [[ -n "$public_ip" && "$public_ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      nextauth_url="${nextauth_scheme}://${public_ip}"
    else
      log "warning: could not determine public IP; NEXTAUTH_URL defaulting to localhost — edit ${env_file} manually if this is a public install"
    fi
  fi

  # Stage 1: generate a fresh GITHUB_WEBHOOK_SECRET so the /api/github/webhook
  # endpoint actually works out of the box. The operator must paste the same
  # value into the repo's webhook "Secret" field (GitHub UI → Settings → Webhooks).
  local github_webhook_secret
  github_webhook_secret=$(openssl rand -hex 32)

  # v0.0.41: FF_AUDIT_SECRET is the HMAC chain key for AuditEvent. Without
  # it `audit()` returns silently without writing (admin/src/lib/audit.ts:138)
  # — every login, host create, deploy, and license check produces a
  # log line "FF_AUDIT_SECRET missing — refusing to write" and the
  # AuditEvent table stays empty. Bank-grade reviewers (per
  # docs/AUDITOR_TRACEABILITY.md) require the chain. Generate once at
  # install; rotate by editing this file + restart `ff-admin`.
  local audit_secret
  audit_secret=$(openssl rand -hex 32)

  cat > "$env_file" <<EOF
# generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ)
DATABASE_URL="postgresql://${DB_USER}:${db_password}@127.0.0.1:5432/${DB_NAME}?schema=public"
NEXTAUTH_URL="${nextauth_url}"
NEXTAUTH_SECRET="${nextauth_secret}"
MASTER_SECRET="${master_secret}"
MASTER_KEY_VERSION="1"
# Forwarded to every provisioned host's bootstrap.sh (certbot registration
# email). Edit after install if you want Let's Encrypt expiry mails to reach
# a shared inbox instead.
ADMIN_EMAIL="${admin_email_default}"
BACKUP_ROOT="/var/backups/spv"
# Note: host VM provisioning uploads the monorepo from /opt/ff-admin via
# tar-over-ssh (admin/src/lib/provisioner.ts, commit a8f65c9+). No git clone
# happens on the host, so VMS_REPO_URL / VMS_REPO_REF are not used and are
# intentionally omitted here.
NODE_ENV="production"
PORT="${NEXT_PORT}"
# v0.0.102 — Plan C bake at runtime. The Next.js standalone bundle calls
# process.env.RELEASE_TAG / RELEASE_CUSTOMER_ID at module-load time
# (admin/src/lib/version.ts); without these in the systemd EnvironmentFile,
# /api/healthz, x-build-tag, layout meta, and audit rows all fall back to
# the dev sentinel "v0.0.0-dev / public-trial". The values come from the
# placeholder block at the top of this script (substituted by the release
# pipeline before signing).
RELEASE_TAG="${RELEASE_TAG}"
RELEASE_CUSTOMER_ID="${RELEASE_CUSTOMER_ID}"
# Initial admin creds (seed-admin reads these, then you should delete this line)
SEED_ADMIN_EMAIL="${admin_email}"
SEED_ADMIN_PASSWORD="${admin_password}"

# ----- Stage 1: auto-update from GitHub ---------------------------------
# Configure the matching GitHub webhook at
#   Settings -> Webhooks -> Add webhook
#     Payload URL: ${nextauth_url}/api/github/webhook
#     Content type: application/json
#     Secret: (paste the value below)
#     SSL: enabled
#     Events: Releases (and optionally Pushes)
GITHUB_WEBHOOK_SECRET="${github_webhook_secret}"

# HMAC chain key for the audit log (admin/src/lib/audit.ts). Without this,
# audit() silently returns without writing — AuditEvent table stays empty.
FF_AUDIT_SECRET="${audit_secret}"

# Polling cadence for the update-runner timer. Systemd units are installed
# with a 60s baseline; change here documents the actual cadence if you
# customise the .timer unit.
FF_POLL_INTERVAL_SECONDS="60"

# SMTP for "update failed" notifications. Leaving empty is fine — the
# dashboard banner is the authoritative in-product surface. Any
# nodemailer-parseable URL works (smtp://, smtps://).
SMTP_URL=""
SMTP_FROM=""
ADMIN_NOTIFY_EMAIL=""

# Optional PAT for the GitHub release poll + admin "Check for updates" UI.
# v0.0.65: install.sh now pre-fills this from the GH_TOKEN env var so the
# same PAT used to clone the (currently private) dist repo authenticates
# the release polling. If empty, /api/system/update GET 404s and the
# auto-update timer never enqueues a run.
GITHUB_API_TOKEN="${GH_TOKEN:-}"

# ----- Stage 2: email 2FA (v0.2.3) --------------------------------------
# Empty = 2FA is ENROLLABLE but NOT enforced (dev-friendly default).
# Set to "1" to require 2FA for every enrolled account on sign-in.
# If you flip this to 1, also set SMTP_URL + SMTP_FROM above — enrollment
# refuses with a clear error when enforcement is on but SMTP is missing.
FF_REQUIRE_2FA=""

# ----- Commercial license ----------------------------------------------
# admin/src/lib/license.ts reads the license JWT from FF_LICENSE_KEY (this
# env var) or falls back to FF_LICENSE_FILE (default /etc/ff-admin/license.key).
# install.sh wrote it to the file, so the env var below can stay empty — we
# list it here so operators know where to paste a rotated key without editing
# a 0400 file owned by the service user.
FF_LICENSE_KEY=""
FF_LICENSE_FILE="/etc/ff-admin/license.key"

# v0.0.130 — when the operator installs with FF_ALLOW_NO_LICENSE=1 (dev/CI
# bypass) we also bake FF_SKIP_BOOT_REKEY=1 into .env. Without this, the
# Next.js instrumentation hook (src/instrumentation.ts) calls
# loadLicenseSignature() at boot and throws LicenseRequiredError because
# no license JWT is present — the admin process crashes on every request
# and the operator sees a non-obvious 500 instead of a clean dev surface.
# Production installs (no FF_ALLOW_NO_LICENSE) leave this empty.
FF_SKIP_BOOT_REKEY="${FF_ALLOW_NO_LICENSE:+1}"
EOF
  chmod 600 "$env_file"
  chown "$SERVICE_USER":"$SERVICE_USER" "$env_file"

  # Remember generated values for this run
  DB_PASSWORD_GENERATED="$db_password"
  export SEED_ADMIN_PASSWORD="$admin_password"
}

setup_postgres() {
  log "configuring PostgreSQL"
  systemctl enable --now postgresql
  # Create role if missing
  if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'" | grep -q 1; then
    sudo -u postgres psql -v ON_ERROR_STOP=1 \
      -c "CREATE ROLE $DB_USER LOGIN PASSWORD '${DB_PASSWORD_GENERATED:?}';"
  else
    # Refresh password from .env (best-effort)
    local dbpw
    dbpw=$(grep '^DATABASE_URL=' "$APP_DIR/.env" | sed -E 's|.*://[^:]+:([^@]+)@.*|\1|')
    if [[ -n "$dbpw" ]]; then
      sudo -u postgres psql -c "ALTER ROLE $DB_USER WITH PASSWORD '$dbpw';" >/dev/null
    fi
  fi
  # Create DB if missing
  if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1; then
    sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
  fi
}

npm_build() {
  if [[ -n "${FF_AIRGAP_DEBS:-}" && -d "$APP_DIR/node_modules" ]]; then
    log "airgap: using node_modules already shipped in tarball ($(du -sh $APP_DIR/node_modules | awk '{print $1}'))"
  else
    log "npm ci"
    sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && npm ci --no-audit --no-fund"
  fi
  log "prisma generate (before build so engine is in node_modules/.prisma/client)"
  sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && set -a; . ./.env; set +a; npx prisma generate"
  log "next build"
  sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && npm run build"
  # Next's output:"standalone" copies a minimal server bundle but NOT:
  #   - generated Prisma client / engines
  #   - .next/static/ (JS/CSS chunks) — 404s on every page load without this
  #   - public/ (static assets)
  local standalone_root="$APP_DIR/.next/standalone"
  local standalone_nm="$standalone_root/node_modules"
  if [[ -d "$standalone_root" ]]; then
    log "copy prisma client + engines into standalone"
    sudo mkdir -p "$standalone_nm"
    sudo cp -r "$APP_DIR/node_modules/.prisma" "$standalone_nm/" 2>/dev/null || true
    sudo cp -r "$APP_DIR/node_modules/@prisma" "$standalone_nm/" 2>/dev/null || true
    log "copy .next/static + public into standalone"
    sudo rm -rf "$standalone_root/.next/static"
    sudo cp -r "$APP_DIR/.next/static" "$standalone_root/.next/" 2>/dev/null || true
    if [[ -d "$APP_DIR/public" ]]; then
      sudo rm -rf "$standalone_root/public"
      sudo cp -r "$APP_DIR/public" "$standalone_root/" 2>/dev/null || true
    fi
    sudo chown -R "$SERVICE_USER:$SERVICE_USER" "$standalone_root" 2>/dev/null || true
  fi
  log "prisma migrate deploy"
  sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && set -a; . ./.env; set +a; node_modules/.bin/prisma migrate deploy"
  # Compile scripts (seed-admin, backup-hosts, add-admin) to scripts/dist/
  # so cron/ops can call plain node without ts-node (dev dep, fragile).
  log "compile scripts/ to scripts/dist/"
  sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && node_modules/.bin/tsc -p tsconfig.scripts.json"
}

seed_admin() {
  log "seeding initial admin user"
  sudo -u "$SERVICE_USER" -H bash -lc "cd $APP_DIR && set -a; . ./.env; set +a; node scripts/dist/scripts/seed-admin.js"
}

write_systemd_unit() {
  log "installing systemd unit"
  # ReadWritePaths= below binds these paths into the unit's mount
  # namespace. Systemd refuses to start the service if the path is missing
  # (exit 226/NAMESPACE), so create them *before* `systemctl enable --now`.
  # seed_stage1_state runs this same mkdir later — it's idempotent.
  mkdir -p /var/backups/spv /var/log
  chown "$SERVICE_USER":"$SERVICE_USER" /var/backups/spv
  chmod 0700 /var/backups/spv
  # iter-3 B7: even though the certbot apt package creates these dirs, a
  # `-` prefix on ReadWritePaths silently SKIPS the bind-mount when the
  # path is missing at unit-start. If apt installs certbot but lazily
  # defers /var/lib/letsencrypt creation until first use, the systemd
  # mount namespace cements the path as RO and certbot then fails with
  # `[Errno 30] Read-only file system: '/var/lib/letsencrypt'` on
  # `ff-admin-attach-domain`. Pre-creating them here guarantees the bind
  # mount happens, so we can drop the `-` prefix below.
  mkdir -p /etc/letsencrypt /var/lib/letsencrypt /var/log/letsencrypt
  cat > /etc/systemd/system/ff-admin.service <<EOF
[Unit]
Description=SPV Admin (Next.js)
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/.env
# Next's output:'standalone' emits server.js at the project-root level of the
# standalone tree. admin/ IS the Next project root (next.config.mjs is there),
# so the path is flat — NOT .next/standalone/admin/server.js.
ExecStart=/usr/bin/node $APP_DIR/.next/standalone/server.js
Restart=always
RestartSec=3
# hardening
# v0.0.49: NoNewPrivileges cannot be enabled here. ff-admin legitimately
# needs to invoke sudo for two narrow wrappers: /usr/local/bin/ff-admin-
# attach-domain (operator-driven domain attach + certbot) and
# /bin/systemctl restart ff-admin (post-rotation reload). Both are
# allow-listed in /etc/sudoers.d/ff-admin to specific commands only;
# the surface stays narrow, but the exec must be permitted to elevate.
# NoNewPrivileges=yes silently blocks every sudo from this process,
# producing "sudo: The 'no new privileges' flag is set" — exactly the
# error a customer hit on 2026-04-27 when they clicked "Attach domain".
# Mirrors the comment in vms/bootstrap.sh's step_systemd for ff-host-api.
ProtectSystem=strict
# v0.0.68: include /etc/nginx + /etc/ff-admin + /run + /etc/letsencrypt
# so /usr/local/bin/ff-admin-attach-domain (called via NOPASSWD sudo
# from this process) can rewrite the vhost, run nginx -t (which opens
# /run/nginx.pid) + reload, and let certbot store its state. The
# wrapper inherits this unit's mount namespace, so ProtectSystem=strict
# otherwise makes /etc + /run read-only even for the sudo'd process.
# iter-3 B7: pre-create the certbot dirs above so we can drop the
# leading dash that previously made them optional. Optional bind-mounts
# silently skip when the path is missing at unit-start, which left
# certbot with EROFS once it lazily created /var/lib/letsencrypt.
ReadWritePaths=$INSTALL_DIR /var/backups/spv /var/log /etc/nginx /etc/ff-admin /run /etc/letsencrypt /var/lib/letsencrypt
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
EOF
  # copy static assets into standalone tree (next standalone doesn't do this)
  if [[ -d "$APP_DIR/.next/standalone" ]]; then
    # In monorepo mode next emits .next/standalone/admin/{server.js,...}; static
    # and public need to land alongside it.
    local standalone_app="$APP_DIR/.next/standalone/admin"
    if [[ ! -d "$standalone_app" ]]; then
      # Fallback for non-monorepo layouts where next uses .next/standalone/ directly.
      standalone_app="$APP_DIR/.next/standalone"
    fi
    mkdir -p "$standalone_app/.next"
    cp -r "$APP_DIR/.next/static" "$standalone_app/.next/static" 2>/dev/null || true
    [[ -d "$APP_DIR/public" ]] && cp -r "$APP_DIR/public" "$standalone_app/public" 2>/dev/null || true
    chown -R "$SERVICE_USER":"$SERVICE_USER" "$APP_DIR/.next"
  fi
  systemctl daemon-reload
  systemctl enable --now ff-admin
}

install_admin_maintenance_page() {
  # v0.0.114 — graceful "Update in progress" page served by nginx as the
  # error_page handler when ff-admin is unreachable (restart during
  # auto-update or domain-attach). Static, polls /api/healthz, bounces
  # the operator back to their original URL as soon as the upstream
  # answers. Pre-fix the operator saw a raw nginx 502 / "Internal
  # Server Error" page and assumed the update had failed.
  log "installing admin maintenance page at /var/www/ff-admin-static/maintenance.html"
  install -d -m 0755 /var/www/ff-admin-static
  if [[ -f "$APP_DIR/nginx/maintenance.html" ]]; then
    install -m 0644 "$APP_DIR/nginx/maintenance.html" /var/www/ff-admin-static/maintenance.html
  else
    log "warning: $APP_DIR/nginx/maintenance.html missing — skipping"
  fi
}

install_security_headers_snippet() {
  # Stage 2 (v0.2.0): install the shared security-headers snippet and the
  # http-scope limit_req_zone so every server block can `include` it.
  log "installing admin nginx security-headers snippet + limit_req_zone"
  mkdir -p /etc/nginx/snippets /etc/nginx/conf.d
  install -m 0644 "$APP_DIR/nginx/security-headers.conf" \
    /etc/nginx/snippets/ff-admin-security-headers.conf
  cat > /etc/nginx/conf.d/ff-admin-limits.conf <<'EOF'
# Stage 2 (v0.2.0): per-IP rate limit zone for the admin control plane.
# 20r/s baseline, burst/nodelay set in the server block.
limit_req_zone $binary_remote_addr zone=ff_admin:10m rate=20r/s;
EOF
  chmod 0644 /etc/nginx/conf.d/ff-admin-limits.conf
}

install_selfsigned_admin() {
  # Stage 2 (v0.2.0): when HTTPS_MODE=selfsigned, generate a local cert into
  # /etc/ff-admin/tls and render the selfsigned nginx template.
  if [[ "$HTTPS_MODE" != "selfsigned" ]]; then return 0; fi
  log "generating self-signed TLS cert at /etc/ff-admin/tls/"
  mkdir -p /etc/ff-admin/tls
  chmod 0700 /etc/ff-admin/tls
  if [[ ! -f /etc/ff-admin/tls/cert.pem || ! -f /etc/ff-admin/tls/key.pem ]]; then
    local subj="/CN=ff-admin-selfsigned"
    openssl req -x509 -newkey rsa:2048 -nodes \
      -keyout /etc/ff-admin/tls/key.pem \
      -out /etc/ff-admin/tls/cert.pem \
      -days 825 -subj "$subj" >/dev/null 2>&1
    chmod 0600 /etc/ff-admin/tls/key.pem
    chmod 0644 /etc/ff-admin/tls/cert.pem
  fi
}

# v0.0.33 — Cloudflare real-IP module.
# SCOPE: WECO does NOT bundle, recommend, or operate any CDN/WAF. The
# customer chooses their CDN, signs the contract, and runs the DNS.
# This function only adjusts nginx so the audit log + rate limiter
# observe real client IPs (CF-Connecting-IP) when Cloudflare is in
# front. Without this, every request appears to come from a Cloudflare
# proxy IP and per-IP rate-limiting / per-IP audit becomes useless.
#
# The IP ranges below are the static publication of
# https://www.cloudflare.com/ips-v4/ + ips-v6/ as of 2026-04. Customers
# should re-run `install.sh --upgrade-tls --cloudflare` quarterly so
# any new ranges are picked up. (Or fetch live with curl, but that
# adds an outbound dependency at install time which conflicts with
# the air-gap install path.)
write_cloudflare_realip_conf() {
  if [[ "$ENABLE_CLOUDFLARE" -ne 1 ]]; then return 0; fi
  log "writing /etc/nginx/conf.d/cloudflare-realip.conf"
  cat > /etc/nginx/conf.d/cloudflare-realip.conf <<'CFCONF'
# Managed by ff-admin install.sh --cloudflare. Vendor scope note:
# WECO does not host or operate Cloudflare; this file only tells nginx
# that the front proxy is trusted to set CF-Connecting-IP. The customer
# is responsible for the Cloudflare account, plan, WAF rules, DDoS
# settings, and bot-fight configuration.
#
# Source: https://www.cloudflare.com/ips/ — refresh quarterly.
set_real_ip_from 173.245.48.0/20;
set_real_ip_from 103.21.244.0/22;
set_real_ip_from 103.22.200.0/22;
set_real_ip_from 103.31.4.0/22;
set_real_ip_from 141.101.64.0/18;
set_real_ip_from 108.162.192.0/18;
set_real_ip_from 190.93.240.0/20;
set_real_ip_from 188.114.96.0/20;
set_real_ip_from 197.234.240.0/22;
set_real_ip_from 198.41.128.0/17;
set_real_ip_from 162.158.0.0/15;
set_real_ip_from 104.16.0.0/13;
set_real_ip_from 104.24.0.0/14;
set_real_ip_from 172.64.0.0/13;
set_real_ip_from 131.0.72.0/22;
set_real_ip_from 2400:cb00::/32;
set_real_ip_from 2606:4700::/32;
set_real_ip_from 2803:f800::/32;
set_real_ip_from 2405:b500::/32;
set_real_ip_from 2405:8100::/32;
set_real_ip_from 2a06:98c0::/29;
set_real_ip_from 2c0f:f248::/32;
real_ip_header CF-Connecting-IP;
real_ip_recursive on;
CFCONF
}

write_nginx_conf() {
  log "installing nginx reverse proxy (https-mode=$HTTPS_MODE)"
  local conf_path="/etc/nginx/sites-available/$NGINX_CONF_NAME"
  write_cloudflare_realip_conf

  # v0.0.108 — preserve an already-attached LE conf so a later install.sh
  # run (operator re-running install-admin.sh on a configured box, or an
  # auto-update path that re-invokes this function) does NOT silently
  # revert HTTPS to self-signed.  The attach flow
  # (/usr/local/bin/ff-admin-attach-domain, lib/admin-domain.ts) is the
  # only path that legitimately rewrites this conf for a real FQDN;
  # install.sh should leave it alone if a working LE cert is already
  # wired in.  Detection: existing conf references an
  # /etc/letsencrypt/live/<fqdn>/fullchain.pem AND that file exists
  # non-empty.  --upgrade-tls is intentionally exempt: that mode wants
  # to rewrite the cert pair.
  if [[ -f "$conf_path" && "$UPGRADE_TLS" -ne 1 ]]; then
    local existing_le_cert
    existing_le_cert=$(grep -oE 'ssl_certificate[[:space:]]+/etc/letsencrypt/live/[^[:space:];]+/fullchain\.pem' "$conf_path" \
      | head -1 | awk '{print $2}')
    if [[ -n "$existing_le_cert" && -s "$existing_le_cert" ]]; then
      log "preserving existing LE-attached nginx conf (cert: $existing_le_cert) — re-run ff-admin-attach-domain to rewrite"
      return 0
    fi
  fi

  if [[ "$HTTPS_MODE" == "selfsigned" ]]; then
    # Render template (replace {{NEXT_PORT}}).
    sed "s/{{NEXT_PORT}}/${NEXT_PORT}/g" \
      "$APP_DIR/nginx/selfsigned.conf.template" > "$conf_path"
    rm -f /etc/nginx/sites-enabled/default
    ln -sf "$conf_path" "/etc/nginx/sites-enabled/$NGINX_CONF_NAME"
    nginx -t
    systemctl reload nginx
    return 0
  fi
  if [[ -n "$ADMIN_DOMAIN" ]]; then
    # F-06: HTTPS requested. Write an HTTP-only server block first so certbot
    # can solve HTTP-01, then let `certbot --nginx` rewrite it in place with
    # listen 443 ssl, ssl_certificate_*, and HSTS.
    cat > "$conf_path" <<EOF
# Managed by ff-admin install.sh. Domain mode: ${ADMIN_DOMAIN}.
server {
  listen 80;
  listen [::]:80;
  server_name ${ADMIN_DOMAIN};

  client_max_body_size 50M;
  proxy_buffering off;
  proxy_read_timeout 600s;
  proxy_send_timeout 600s;

  include /etc/nginx/snippets/ff-admin-security-headers.conf;

  # Stage 1: GitHub webhooks are tiny JSON payloads (<10KB). Cap at 64k so
  # a malformed / hostile caller can't exhaust memory on this public route.
  location = /api/github/webhook {
    client_max_body_size 64k;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
  }

  # Stage 2: credential endpoints get tighter bursts (fail2ban complements).
  location = /api/auth/callback/credentials {
    limit_req zone=ff_admin burst=5 nodelay;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
  }
  location = /api/auth/2fa/verify {
    limit_req zone=ff_admin burst=5 nodelay;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
  }

  # HSTS is added to the HTTPS block below after certbot runs.
  location / {
    limit_req zone=ff_admin burst=40 nodelay;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
    proxy_set_header   Upgrade           \$http_upgrade;
    proxy_set_header   Connection        "upgrade";
  }
}
EOF
  else
    # No domain + HTTPS_MODE=none → plain HTTP on 80 (legacy / dev only).
    cat > "$conf_path" <<EOF
server {
  listen 80 default_server;
  listen [::]:80 default_server;
  server_name _;

  client_max_body_size 50M;
  proxy_buffering off;
  proxy_read_timeout 600s;
  proxy_send_timeout 600s;

  include /etc/nginx/snippets/ff-admin-security-headers.conf;

  # Stage 1: cap GitHub webhook body size at 64k on this public route.
  location = /api/github/webhook {
    client_max_body_size 64k;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
  }

  # Stage 2: credential endpoints get tighter bursts.
  location = /api/auth/callback/credentials {
    limit_req zone=ff_admin burst=5 nodelay;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
  }
  location = /api/auth/2fa/verify {
    limit_req zone=ff_admin burst=5 nodelay;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
  }

  location / {
    limit_req zone=ff_admin burst=40 nodelay;
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
    proxy_set_header   Upgrade           \$http_upgrade;
    proxy_set_header   Connection        "upgrade";
  }
}
EOF
  fi
  # Remove the stock "default" so our server block takes over port 80.
  rm -f /etc/nginx/sites-enabled/default
  ln -sf "$conf_path" "/etc/nginx/sites-enabled/$NGINX_CONF_NAME"
  nginx -t
  systemctl reload nginx
}

install_certbot_admin() {
  # F-06: only called when --domain is provided. Runs certbot --nginx which
  # mutates the nginx conf in place to add listen 443 + ssl_*. We then
  # append HSTS if not already present.
  if [[ -z "$ADMIN_DOMAIN" ]]; then return 0; fi

  if [[ "$HTTPS_MODE" == "provided" ]]; then
    # P1.12 — air-gap: install operator-supplied cert + key without contacting
    # any ACME server. The operator generated this cert via their internal
    # ACME (Smallstep, step-ca) or PKI and supplied it via --tls-cert/--tls-key.
    log "airgap: installing operator-supplied TLS cert for $ADMIN_DOMAIN"
    install -m 0644 -o root -g root "$TLS_CERT" /etc/ssl/ff-admin-fullchain.pem
    install -m 0600 -o root -g root "$TLS_KEY"  /etc/ssl/ff-admin-privkey.pem
    local conf_path="/etc/nginx/sites-available/$NGINX_CONF_NAME"
    # Replace listen 80; selfsigned-or-cert block with a TLS one. Idempotent:
    # repeated runs replace the cert paths, no duplicate listen blocks.
    cat > "$conf_path" <<NGINX
server {
  listen 80;
  server_name $ADMIN_DOMAIN;
  return 301 https://\$host\$request_uri;
}
server {
  listen 443 ssl http2;
  server_name $ADMIN_DOMAIN;
  ssl_certificate     /etc/ssl/ff-admin-fullchain.pem;
  ssl_certificate_key /etc/ssl/ff-admin-privkey.pem;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  add_header X-Frame-Options "DENY" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  client_max_body_size 50m;
  location / {
    proxy_pass         http://127.0.0.1:${NEXT_PORT};
    proxy_set_header   Host              \$host;
    proxy_set_header   X-Real-IP         \$remote_addr;
    proxy_set_header   X-Forwarded-For   \$proxy_add_x_forwarded_for;
    proxy_set_header   X-Forwarded-Proto \$scheme;
    proxy_http_version 1.1;
    proxy_set_header   Upgrade           \$http_upgrade;
    proxy_set_header   Connection        "upgrade";
  }
}
NGINX
    ln -sf "$conf_path" "/etc/nginx/sites-enabled/$NGINX_CONF_NAME"
    nginx -t && systemctl reload nginx
    return 0
  fi

  log "installing certbot"
  DEBIAN_FRONTEND=noninteractive apt-get install -y certbot python3-certbot-nginx

  # Admin email: reuse SEED_ADMIN_EMAIL from .env if present (already defaults
  # to admin@local, which Let's Encrypt accepts as a nonvalid-but-parseable
  # registration email). Users in production should edit /opt/ff-admin/admin/.env.
  local le_email="admin@${ADMIN_DOMAIN}"
  if [[ -f "$APP_DIR/.env" ]]; then
    local seeded
    seeded=$(grep '^SEED_ADMIN_EMAIL=' "$APP_DIR/.env" | sed -E 's/^[^=]+="?([^"]+)"?$/\1/' || true)
    if [[ -n "${seeded:-}" && "$seeded" == *"@"* && "$seeded" != "admin@local" ]]; then
      le_email="$seeded"
    fi
  fi

  log "requesting Let's Encrypt cert for $ADMIN_DOMAIN (email $le_email)"
  if ! certbot --nginx \
    -d "$ADMIN_DOMAIN" \
    --non-interactive --agree-tos \
    -m "$le_email" \
    --redirect; then
    log "certbot failed — inspect /var/log/letsencrypt/ and re-run 'sudo certbot --nginx -d $ADMIN_DOMAIN'"
    return 0
  fi

  # Ensure HSTS is present in the :443 block certbot just wrote.
  local conf_path="/etc/nginx/sites-available/$NGINX_CONF_NAME"
  if ! grep -q "Strict-Transport-Security" "$conf_path"; then
    # Insert HSTS inside the listen 443 block. Simpler: append a server-scope
    # add_header right before the first closing brace of the ssl block.
    awk '
      /listen 443/ { in443=1 }
      in443 && /server_name/ && !done {
        print;
        print "  add_header Strict-Transport-Security \"max-age=31536000; includeSubDomains\" always;";
        done=1;
        next
      }
      { print }
    ' "$conf_path" > "$conf_path.new" && mv "$conf_path.new" "$conf_path"
    nginx -t && systemctl reload nginx
  fi
}

install_admin_domain_wrapper() {
  # v0.0.44: install the narrow root wrapper that the admin UI's
  # "Attach domain to admin" page invokes via NOPASSWD sudo. Mirrors the
  # host-side ff-certbot pattern: only --domain <fqdn> is accepted, regex
  # is validated inside the wrapper, no shell metacharacters reach certbot.
  local src="$APP_DIR/scripts/ff-admin-attach-domain"
  local dst=/usr/local/bin/ff-admin-attach-domain
  if [[ ! -f "$src" ]]; then
    log "warning: $src not present — skipping admin-domain wrapper install"
    return 0
  fi
  install -m 0755 -o root -g root "$src" "$dst"
  log "installed $dst"

  # Sudoers rule: ffadmin can run only this exact wrapper, with
  # ADMIN_EMAIL preserved across the sudo boundary so certbot registers
  # under the operator's real address (not admin@example.com — same
  # bug class as host-side, fixed in v0.0.42).
  local sf=/etc/sudoers.d/ff-admin
  # v0.0.60 — single source of truth at admin/sudoers/ff-admin. Same file
  # is also re-installed on every auto-update by update-worker.ts so new
  # grants land without operators having to re-run install.sh --upgrade-tls.
  local sudoers_template="$APP_DIR/sudoers/ff-admin"
  if [[ -f "$sudoers_template" ]]; then
    cp "$sudoers_template" "$sf.new"
  else
    # Fallback for older trees that don't ship the template yet.
    cat > "$sf.new" <<EOF
Defaults:$SERVICE_USER !requiretty
Defaults:$SERVICE_USER env_keep += "ADMIN_EMAIL"
$SERVICE_USER ALL=(root) NOPASSWD: /usr/local/bin/ff-admin-attach-domain
$SERVICE_USER ALL=(root) NOPASSWD: /bin/systemctl restart ff-admin
$SERVICE_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart ff-admin
$SERVICE_USER ALL=(root) NOPASSWD: /bin/systemctl start ff-admin-update.service
$SERVICE_USER ALL=(root) NOPASSWD: /usr/bin/systemctl start ff-admin-update.service
$SERVICE_USER ALL=(root) NOPASSWD: /bin/systemctl status ff-admin-update.service
$SERVICE_USER ALL=(root) NOPASSWD: /usr/bin/systemctl status ff-admin-update.service
EOF
  fi
  chmod 0440 "$sf.new"
  if visudo -cf "$sf.new" >/dev/null 2>&1; then
    mv "$sf.new" "$sf"
    log "installed/refreshed $sf"
  else
    rm -f "$sf.new"
    log "ERROR: visudo rejected $sf.new — admin-domain wrapper not callable from UI"
    return 1
  fi
}

install_update_systemd() {
  # Stage 1: install the three systemd units (update timer+service, poll
  # timer+service). The unit files ship in the repo under admin/systemd/.
  # We symlink into /etc/systemd/system so `systemctl daemon-reload` picks
  # them up; an update-admin.sh pass is enough to refresh a changed unit.
  log "installing Stage 1 auto-update systemd units"
  local src_dir="$APP_DIR/systemd"
  if [[ ! -d "$src_dir" ]]; then
    log "warning: $src_dir not present — skipping Stage 1 auto-update units"
    return 0
  fi
  local units=(
    ff-admin-update.service
    ff-admin-update.timer
    ff-admin-poll.service
    ff-admin-poll.timer
  )
  for u in "${units[@]}"; do
    if [[ ! -f "$src_dir/$u" ]]; then
      log "warning: $src_dir/$u missing — skipping"
      continue
    fi
    cp -f "$src_dir/$u" "/etc/systemd/system/$u"
    chmod 0644 "/etc/systemd/system/$u"
  done
  systemctl daemon-reload
  # Enable the two timers; services are triggered by the timers themselves.
  systemctl enable --now ff-admin-update.timer ff-admin-poll.timer || true
}

seed_stage1_state() {
  # Stage 1: /var/lib/ff-admin holds the last-activity marker and the
  # current-tag / previous-tag state files.
  log "seeding Stage 1 state dir at /var/lib/ff-admin"
  mkdir -p /var/lib/ff-admin
  # ffadmin needs write access so the dashboard layout can touch last-activity.
  chown "$SERVICE_USER":"$SERVICE_USER" /var/lib/ff-admin
  chmod 0750 /var/lib/ff-admin

  # Seed current-tag if it doesn't exist AND HEAD is exactly on a tag.
  # iter-3 B13: pre-iter-3 we wrote the literal "unreleased" sentinel
  # when describe failed, but the worker's bootstrap path then ran
  # `git checkout -f "unreleased"` and crashed because that ref does
  # not exist in the dist repo. Now: only persist a real vX.Y.Z tag.
  # Missing file = "anything newer wins" — both update-poll-fallback
  # and update-worker handle that correctly.
  local tag_file="/var/lib/ff-admin/current-tag"
  if [[ ! -f "$tag_file" ]] && [[ -d "$INSTALL_DIR/.git" ]]; then
    local current_tag
    current_tag=$(git -C "$INSTALL_DIR" describe --exact-match --tags HEAD 2>/dev/null || true)
    if [[ -n "$current_tag" ]]; then
      printf '%s\n' "$current_tag" > "$tag_file"
      chown "$SERVICE_USER":"$SERVICE_USER" "$tag_file"
      chmod 0640 "$tag_file"
    fi
  fi

  # Create an empty last-activity file so the worker has a known mtime
  # to compare against (treat "no file" as "idle" anyway, but this keeps
  # the first run's behaviour deterministic).
  local activity_file="/var/lib/ff-admin/last-activity"
  if [[ ! -f "$activity_file" ]]; then
    : > "$activity_file"
    chown "$SERVICE_USER":"$SERVICE_USER" "$activity_file"
    chmod 0640 "$activity_file"
  fi
}

install_fail2ban() {
  # Stage 2 (v0.2.1): install fail2ban with the admin-scoped filter and jail.
  # v0.0.67 — quiet the package install. fail2ban 1.0.2 on Python 3.12 emits
  # cosmetic SyntaxWarnings during post-install (test-case regex literals);
  # dpkg also leaks "Reading database..." progress past `-qq`. Both confuse
  # operators into thinking install failed. We drop both via a grep filter,
  # preserving real errors. dpkg -s after the run is the actual success
  # gate, not the apt exit code.
  log "installing fail2ban"
  ( apt_install_quiet fail2ban || true ) >&2
  if ! dpkg -s fail2ban >/dev/null 2>&1; then
    log "warning: fail2ban install failed — re-run manually once the apt repo is reachable"
    return 0
  fi
  install -m 0644 "$APP_DIR/fail2ban/filter.d/ff-admin-auth.conf" \
    /etc/fail2ban/filter.d/ff-admin-auth.conf
  install -m 0644 "$APP_DIR/fail2ban/jail.d/ff-admin.conf" \
    /etc/fail2ban/jail.d/ff-admin.conf
  systemctl enable fail2ban >/dev/null 2>&1 || true
  # Reload rather than restart so active bans survive.
  systemctl reload fail2ban 2>/dev/null || systemctl restart fail2ban || true
}

install_ufw() {
  # Stage 2 (v0.2.1): default-deny incoming, allow 22/80/443. Idempotent.
  log "installing ufw"
  ( apt_install_quiet ufw || true ) >&2
  if ! dpkg -s ufw >/dev/null 2>&1; then
    log "warning: ufw install failed — re-run manually once the apt repo is reachable"
    return 0
  fi
  # Set policies BEFORE enabling so we don't briefly orphan SSH.
  ufw --force default deny incoming >/dev/null
  ufw --force default allow outgoing >/dev/null
  ufw allow 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  # --force: skip the "are you sure" prompt on first enable.
  ufw --force enable >/dev/null
}

install_cron() {
  log "installing nightly backup cron (02:00 UTC)"
  # F-07: backup root is owned by the service user and restricted to 0700
  # (tarballs and pg_dumps contain host SSH keys via encrypted_credentials and
  # admin DB rows).
  mkdir -p /var/backups/spv /var/log
  chown "$SERVICE_USER":"$SERVICE_USER" /var/backups/spv
  chmod 0700 /var/backups/spv
  # Runs as ffadmin because it needs to read /opt/ff-admin/.env (mode 600).
  # Uses the pre-compiled JS (scripts/dist/) — no ts-node at cron time.
  local cron_line="0 2 * * * cd $APP_DIR && /usr/bin/sudo -u $SERVICE_USER -H bash -lc 'set -a; . ./.env; set +a; node scripts/dist/scripts/backup-hosts.js' >> /var/log/ff-admin-backup.log 2>&1"
  # v0.0.5: capture + test without a pipeline. On a fresh VM `crontab -l`
  # exits 1 ("no crontab for root"); under `set -eo pipefail` that non-zero
  # combined with a non-matching -Fq at the rightmost tripped the caller
  # (curl|sudo bash) in a way that killed install.sh silently before
  # mark_installed. `|| true` swallows the "no crontab" exit; grep -E with
  # an unescaped alternation replaces the previous broken "-Fq … \| …"
  # form that only matched the literal backslash-pipe.
  local existing
  existing="$(crontab -l 2>/dev/null || true)"
  if printf '%s\n' "$existing" | grep -qE 'scripts/(dist/scripts/)?backup-hosts\.(js|ts)'; then
    log "cron already installed"
  else
    { printf '%s\n' "$existing"; printf '%s\n' "$cron_line"; } | crontab -
  fi
  touch /var/log/ff-admin-backup.log
  chown "$SERVICE_USER":"$SERVICE_USER" /var/log/ff-admin-backup.log
}

mark_installed() {
  touch "$INSTALL_DIR/.installed"
  chown "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR/.installed"
}

print_summary() {
  local ip
  ip=$(hostname -I | awk '{print $1}')
  local fp
  fp=$(ssh-keyscan -q -t ed25519 "$ip" 2>/dev/null | ssh-keygen -lf - 2>/dev/null | awk '{print $2}' || true)
  local admin_email
  admin_email=$(grep '^SEED_ADMIN_EMAIL=' "$APP_DIR/.env" | sed -E 's/^[^=]+="?([^"]+)"?$/\1/')
  local admin_password
  admin_password=$(grep '^SEED_ADMIN_PASSWORD=' "$APP_DIR/.env" | sed -E 's/^[^=]+="?([^"]+)"?$/\1/')

  local url_line
  local tls_line
  case "$HTTPS_MODE" in
    letsencrypt)
      url_line="https://${ADMIN_DOMAIN}/"
      tls_line="TLS:       enabled (Let's Encrypt via certbot --nginx, HSTS on)"
      ;;
    selfsigned)
      url_line="https://${ip}/"
      tls_line="TLS:       enabled (self-signed cert at /etc/ff-admin/tls/).
               Browser will show an \"unverified certificate\" warning until
               you attach a real FQDN. Upgrade with:
                 sudo bash install.sh --upgrade-tls --domain <fqdn>"
      ;;
    none)
      url_line="http://${ip}/"
      tls_line="TLS:       *** DISABLED *** admin is serving plain HTTP (--https-mode=none).
               Re-run with:   sudo bash install.sh --domain <fqdn>
               to provision HTTPS via Let's Encrypt."
      ;;
  esac

  cat <<EOF

================================================================
SPV Admin installed.

  URL:       ${url_line}
  User:      ${admin_email:-admin@local}
  Password:  ${admin_password}

  ${tls_line}

  Server ed25519 SSH fingerprint:  ${fp:-unknown}

Next steps:
  1. Log in and change the admin password (Phase 2 adds a UI for this; for
     now update the row in the User table directly).
  2. Add your first host VM at /hosts/new.
  3. Remove the SEED_ADMIN_PASSWORD line from ${APP_DIR}/.env once
     you've logged in once.
  4. Stage 1 auto-update: configure the GitHub webhook at
       Settings -> Webhooks -> Add webhook
         Payload URL: ${url_line%/}/api/github/webhook
         Content type: application/json
         Secret: (value in GITHUB_WEBHOOK_SECRET in ${APP_DIR}/.env)
         Events: Releases
     Verify ff-admin-update.timer + ff-admin-poll.timer are active:
       systemctl list-timers | grep ff-admin

Logs:
  journalctl -u ff-admin -f
  tail -F /var/log/ff-admin-backup.log
================================================================
EOF
}

main() {
  require_root
  self_check
  require_license_key
  check_os
  check_disk_encryption
  idempotency_marker
  if [[ "$UPGRADE_TLS" -eq 1 ]]; then
    # Stage 2: --upgrade-tls only touches the TLS and nginx steps.
    log "--upgrade-tls: restricted run (security-headers + nginx + cert only)"
    install_security_headers_snippet
    install_admin_maintenance_page
    install_selfsigned_admin
    write_nginx_conf
    install_certbot_admin
    install_admin_domain_wrapper
    log "--upgrade-tls: done"
    exit 0
  fi
  apt_prereqs
  install_node
  create_user
  # v0.0.74 — `FF_INSTALL_LOCAL=1` short-circuits source fetch entirely. The
  # caller is expected to have already populated $INSTALL_DIR (typically by
  # `scp + tar -xzf` from a developer laptop). Used by the regression
  # harness to deploy uncommitted changes against a fresh VM. Refuses to
  # proceed if the dir doesn't already look like a monorepo checkout.
  if [[ "${FF_INSTALL_LOCAL:-0}" == "1" ]]; then
    if [[ ! -f "$INSTALL_DIR/admin/package.json" ]]; then
      die "FF_INSTALL_LOCAL=1 but $INSTALL_DIR/admin/package.json is missing. scp the source tree first."
    fi
    log "FF_INSTALL_LOCAL=1 — using pre-uploaded source at $INSTALL_DIR"
    # v0.0.74 — drop a synthetic .ff-commit so the host bootstrap's
    # resolveExpectedCommit() helper has something to pin (BUG-BOOT-5).
    # Real git installs use the real HEAD SHA; tarball installs hash the
    # bootstrap.sh content as a stand-in so two identical tarballs share
    # the same expected_commit and self-update can compare meaningfully.
    if [[ ! -f "$INSTALL_DIR/.ff-commit" ]]; then
      local synthetic
      synthetic="local-$(sha256sum "$INSTALL_DIR/vms/bootstrap.sh" | awk '{print substr($1,1,12)}')"
      echo "$synthetic" > "$INSTALL_DIR/.ff-commit"
      log "wrote synthetic .ff-commit: $synthetic"
    fi
    chown -R "$SERVICE_USER":"$SERVICE_USER" "$INSTALL_DIR"
  elif ! fetch_source_tarball; then
    # Prefer signed-tarball source (production flow via dist repo). Fall back
    # to git clone only when release.yml placeholders are unpatched — that
    # happens for internal developer installs running this script straight
    # from a dev branch checkout. Customer installs always hit the tarball.
    log "release placeholders unpatched — falling back to git clone (dev mode)"
    clone_or_update_repo
  fi
  persist_release_config
  persist_license_key
  generate_secrets
  setup_postgres
  npm_build
  seed_admin
  write_systemd_unit
  install_security_headers_snippet
  install_selfsigned_admin
  write_nginx_conf
  install_certbot_admin
  install_admin_domain_wrapper
  seed_stage1_state
  install_update_systemd
  install_fail2ban
  install_ufw
  install_cron
  mark_installed
  print_summary
}

main "$@"

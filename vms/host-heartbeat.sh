#!/bin/sh
# host-heartbeat.sh — minimal license-presence beacon from a host VM.
#
# Sends ONLY:
#   - sha256 hex of the license_id installed on this host
#   - host-api version string (best-effort, for licensor to spot fleets stuck on EOL builds)
# The receiver's web server records the source IP from the TCP connection.
# No PII, no machine-id, no hostname, no site content, no bearer, no JWT.
#
# Disclosed in EULA §6.2. Disable by setting FF_HEARTBEAT=off in /etc/ff-host/env.
#
# Invoked by the ff-host-heartbeat.timer systemd unit once per day.
# Exits 0 on every code path so a failed beacon never escalates to a paged alert.

set -eu

ENV_FILE=/etc/ff-host/env
LICENSE_FILE=/etc/ff-host/license_id
ENDPOINT_DEFAULT="https://weco.nexaxt.com/host-heartbeat"

# Source the host env file if present (provides FF_HEARTBEAT, FF_LICENSE_ID,
# FF_HEARTBEAT_ENDPOINT). Use `set -a` so unexported assignments still export.
if [ -r "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi

# Air-gap opt-out. EULA §6.2 — Enterprise tier may disable.
if [ "${FF_HEARTBEAT:-on}" = "off" ]; then
  exit 0
fi

# Resolve license_id: env var wins, then file, else nothing to send.
LICENSE_ID="${FF_LICENSE_ID:-}"
if [ -z "$LICENSE_ID" ] && [ -r "$LICENSE_FILE" ]; then
  LICENSE_ID=$(tr -d '\r\n\t ' < "$LICENSE_FILE")
fi
if [ -z "$LICENSE_ID" ]; then
  exit 0
fi

# sha256(license_id), hex. sha256sum is in coreutils — present on every Ubuntu
# image bootstrap targets. Strip the trailing "  -" produced by stdin mode.
HASH=$(printf '%s' "$LICENSE_ID" | sha256sum | awk '{print $1}')

# Best-effort version probe: read from /opt/ff-host-src/vms/host-api/package.json
# without requiring node. If anything fails, send "unknown".
VERSION="unknown"
PKG=/opt/ff-host-src/vms/host-api/package.json
if [ -r "$PKG" ]; then
  V=$(awk -F'"' '/"version"[[:space:]]*:/ {print $4; exit}' "$PKG" 2>/dev/null || true)
  if [ -n "$V" ]; then VERSION="$V"; fi
fi

ENDPOINT="${FF_HEARTBEAT_ENDPOINT:-$ENDPOINT_DEFAULT}"

# 10s connect, 20s total. Single retry. Silent on failure (offline is normal).
# We do not log; if you need debugging, run this script by hand from a shell.
curl --silent --show-error \
     --connect-timeout 10 --max-time 20 --retry 1 --retry-delay 5 \
     --header 'Content-Type: application/json' \
     --data "{\"h\":\"$HASH\",\"v\":\"$VERSION\"}" \
     --output /dev/null \
     "$ENDPOINT" >/dev/null 2>&1 || true

exit 0

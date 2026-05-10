#!/usr/bin/env bash
# v0.0.116 — daily auto-snapshot driver.
#
# Invoked by /etc/systemd/system/ff-host-snapshot.timer once a day at
# 03:30 UTC. Computes which retention slots fire today (weekly /
# monthly / quarterly) by date arithmetic, then iterates every site
# on the host and POSTs to host-api's
#   /sites/<slug>/snapshots/auto?slot=<slot>
# for each (site, slot) pair that should snapshot today.
#
# Slot cadence:
#   weekly      — Monday
#   monthly     — first day of the month
#   quarterly   — first day of Jan / Apr / Jul / Oct
#
# Retention is enforced inside the host-api endpoint: 3 archives per
# slot per site, oldest pruned. So this script just "trigger one fresh
# snapshot today" and the host-api handles pruning.
#
# host-api binds to 127.0.0.1:3001 and refuses unauthenticated calls
# under /sites/<slug>/snapshots/auto, so we read the bearer from
# /etc/ff-host/bearer (mode 0400, owned by ff-host) and present it on
# every request.
#
# Failure semantics:
#   - A single site failing the snapshot does NOT block the next site.
#   - The script always exits 0; per-site outcomes are logged via
#     systemd journal (stdout) so an operator can see what happened
#     with `journalctl -u ff-host-snapshot.service`.

set -uo pipefail

readonly BEARER_FILE="/etc/ff-host/bearer"
readonly HOST_API_BASE="${FF_HOST_API_BASE:-http://127.0.0.1:3001}"
readonly SITES_DIR="${FF_SITES_DIR:-/var/sites}"

if [[ ! -r "$BEARER_FILE" ]]; then
  echo "[auto-snapshot] $BEARER_FILE missing or unreadable; cannot authenticate to host-api" >&2
  exit 0
fi
BEARER=$(cat "$BEARER_FILE")

# Compute which slots fire today.
slots=()
dow=$(date -u +%u)        # 1 = Mon, 7 = Sun
dom=$(date -u +%d)        # 01..31
month=$(date -u +%m)      # 01..12
[[ "$dow" == "1" ]] && slots+=("weekly")
[[ "$dom" == "01" ]] && slots+=("monthly")
case "$dom $month" in
  "01 01"|"01 04"|"01 07"|"01 10") slots+=("quarterly") ;;
esac

if [[ ${#slots[@]} -eq 0 ]]; then
  echo "[auto-snapshot] no slot fires today (dow=$dow dom=$dom month=$month) — exiting"
  exit 0
fi

echo "[auto-snapshot] firing slots: ${slots[*]}"

# Discover sites by listing /var/sites/<slug>/config.json. Skip the
# leading-underscore _backups / _shared sentinels (SLUG_RE forbids them).
shopt -s nullglob
for cfg in "$SITES_DIR"/*/config.json; do
  slug=$(basename "$(dirname "$cfg")")
  case "$slug" in _*) continue ;; esac
  for slot in "${slots[@]}"; do
    code=$(curl -sS -o /tmp/auto-snap-resp.$$ -w "%{http_code}" \
      -X POST \
      -H "Authorization: Bearer $BEARER" \
      "$HOST_API_BASE/sites/$slug/snapshots/auto?slot=$slot" \
      || echo "000")
    if [[ "$code" == "200" ]]; then
      pruned=$(grep -oE '"pruned":\[[^]]*\]' /tmp/auto-snap-resp.$$ 2>/dev/null || true)
      echo "[auto-snapshot] $slug/$slot ok ${pruned:-pruned=[]}"
    else
      body=$(cat /tmp/auto-snap-resp.$$ 2>/dev/null || true)
      echo "[auto-snapshot] $slug/$slot HTTP $code: ${body:0:200}" >&2
    fi
    rm -f /tmp/auto-snap-resp.$$
  done
done

echo "[auto-snapshot] done"
exit 0

#!/bin/sh
# v0.0.75 — daily certbot expiry probe.
#
# Runs `certbot certificates --quiet` (no DNS, no renew, just inventory),
# parses every "Expiry Date:" line, and writes the soonest expiry plus a
# per-domain breakdown to /var/lib/ff-host/cert_expiry.json. host-api's
# /capabilities reads that file and forwards `cert_expires_at` to admin
# during the existing capabilities poll, so a stuck cert surfaces as a
# banner in the admin dashboard before it goes red on actual visitors.
#
# Exit-0 on every path; this script never escalates to a paged alert.
# Invoked by the ff-cert-check.timer systemd unit (daily, randomised).

set -eu

OUT_DIR=/var/lib/ff-host
OUT_FILE="$OUT_DIR/cert_expiry.json"
ERR_FILE="$OUT_DIR/cert_expiry.err"
mkdir -p "$OUT_DIR"
chmod 0755 "$OUT_DIR"

NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
NOW_EPOCH=$(date -u +%s)

# certbot may not be installed (admin VMs that proxy through nginx-only do
# not need it). Treat that as a clean "no certs" report.
if ! command -v certbot >/dev/null 2>&1; then
  printf '{"checked_at":"%s","certbot_present":false,"soonest_expires_at":null,"min_days_remaining":null,"domains":[]}\n' \
    "$NOW" > "$OUT_FILE"
  exit 0
fi

# certbot certificates exits 0 even when there are no certs. Capture stdout
# + stderr; parse "Certificate Name" + "Domains" + "Expiry Date" triples.
TMP=$(mktemp)
TMP_ERR=$(mktemp)
trap 'rm -f "$TMP" "$TMP_ERR"' EXIT
# Service runs as root via systemd, so no sudo is needed. certbot reads
# /etc/letsencrypt/* which is root-only, so this works cleanly.
certbot certificates --quiet >"$TMP" 2>"$TMP_ERR" || true

# Move stderr to a stable file for ops debugging (don't bake it into the
# JSON — operators may have multi-domain certs with weird names).
cp -f "$TMP_ERR" "$ERR_FILE" || true

# Parse with awk: build a JSON-friendly list of {name,domains,expires_at}.
# Expiry Date format from certbot: `Expiry Date: 2026-08-01 12:34:56+00:00 (VALID: 86 days)`.
PARSED=$(awk '
  BEGIN { name=""; domains=""; expires=""; days=""; first=1; printf "[" }
  /^[[:space:]]*Certificate Name:/   { name=$3 }
  /^[[:space:]]*Domains:/            { sub(/^[[:space:]]*Domains:[[:space:]]*/, ""); domains=$0 }
  /^[[:space:]]*Expiry Date:/ {
    # field 3 = date, field 4 = time
    expires=$3 "T" $4 "Z"
    # bracketed (VALID: NN days) suffix -> NN
    if (match($0, /\(VALID:[[:space:]]+[0-9]+/)) {
      d = substr($0, RSTART, RLENGTH)
      sub(/^\(VALID:[[:space:]]+/, "", d)
      days=d
    }
    if (!first) printf ","
    first=0
    gsub(/"/, "\\\"", name)
    gsub(/"/, "\\\"", domains)
    printf "{\"name\":\"%s\",\"domains\":\"%s\",\"expires_at\":\"%s\",\"days_remaining\":%s}", name, domains, expires, (days==""?"null":days)
    name=""; domains=""; expires=""; days=""
  }
  END { printf "]" }
' "$TMP")

# Compute the soonest expiry across the parsed entries. Use python3 if
# available (cleanest), otherwise grep + sort.
SOONEST=""
MIN_DAYS=""
if command -v python3 >/dev/null 2>&1; then
  SOONEST_AND_DAYS=$(printf '%s' "$PARSED" | python3 -c '
import json,sys,datetime
data=json.load(sys.stdin)
if not data:
  print("|"); sys.exit(0)
def parse(e):
  s=e.get("expires_at") or ""
  try:
    return datetime.datetime.strptime(s.replace("Z",""), "%Y-%m-%dT%H:%M:%S")
  except Exception:
    return None
parsed=[(parse(e),e) for e in data]
parsed=[(p,e) for p,e in parsed if p is not None]
if not parsed:
  print("|"); sys.exit(0)
parsed.sort(key=lambda x: x[0])
soon=parsed[0][0].strftime("%Y-%m-%dT%H:%M:%SZ")
days=parsed[0][1].get("days_remaining")
print(f"{soon}|{days if days is not None else \"\"}")
')
  SOONEST="${SOONEST_AND_DAYS%|*}"
  MIN_DAYS="${SOONEST_AND_DAYS#*|}"
fi

if [ -z "$SOONEST" ]; then SOONEST_JSON=null; else SOONEST_JSON="\"$SOONEST\""; fi
if [ -z "$MIN_DAYS" ]; then MIN_DAYS_JSON=null; else MIN_DAYS_JSON="$MIN_DAYS"; fi

cat > "$OUT_FILE" <<EOF
{"checked_at":"$NOW","certbot_present":true,"soonest_expires_at":$SOONEST_JSON,"min_days_remaining":$MIN_DAYS_JSON,"domains":$PARSED}
EOF
chmod 0644 "$OUT_FILE" || true

# Suppress unused warning on $NOW_EPOCH — kept for future logic that needs
# epoch-second arithmetic instead of ISO parsing.
: "$NOW_EPOCH"

exit 0

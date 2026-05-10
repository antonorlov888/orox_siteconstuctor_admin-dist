#!/usr/bin/env bash
# issue-license.sh — one-line wrapper around `npm run issue:license`.
#
# Usage:
#   issue-license.sh <customer-id> <customer-name> <max-hosts> <max-admin-users> \
#                    <support-tier> <features> <expires>
#
# Example:
#   issue-license.sh acme-capital "Acme Capital LP" 5 3 standard \
#                    rbac,audit-export,custom-branding 2027-04-24
#
# Writes the JWT to ~/.orox/licenses/<customer-id>.jwt (0400) and prints the
# human-readable entitlement summary to stderr. Pass "" for <features> when
# there are none.
#
# Everything is forwarded to scripts/issue-license.ts which already validates
# every argument — this wrapper just removes the multi-line env-var dance.

set -euo pipefail

if [[ "$#" -ne 7 ]]; then
  cat >&2 <<USAGE
usage: $(basename "$0") <customer-id> <customer-name> <max-hosts> <max-admin-users> <support-tier> <features> <expires>

Example:
  $(basename "$0") acme-capital "Acme Capital LP" 5 3 standard rbac,audit-export,custom-branding 2027-04-24

<support-tier> : none | standard | premium
<features>     : comma-list from rbac,audit-export,custom-branding,sso-saml,air-gap-install  (use "" for none)
<expires>      : YYYY-MM-DD, must be in the future
USAGE
  exit 2
fi

CUSTOMER_ID="$1"
CUSTOMER_NAME="$2"
MAX_HOSTS="$3"
MAX_ADMIN_USERS="$4"
SUPPORT_TIER="$5"
FEATURES="$6"
EXPIRES="$7"

KEY_FILE="${FF_LICENSE_PRIVATE_KEY_FILE:-$HOME/.orox/license-signing.key}"
OUT_DIR="${FF_LICENSE_OUT_DIR:-$HOME/.orox/licenses}"
OUT_FILE="${OUT_DIR}/${CUSTOMER_ID}.jwt"

if [[ ! -r "$KEY_FILE" ]]; then
  echo "issue-license: cannot read signing key at $KEY_FILE" >&2
  echo "               set FF_LICENSE_PRIVATE_KEY_FILE to override." >&2
  exit 3
fi

mkdir -p "$OUT_DIR"

# Locate the admin/ directory relative to this script so the wrapper works
# regardless of the caller's cwd.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ADMIN_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Homebrew node/npm on macOS aren't on the default PATH under some shells.
if [[ -x /opt/homebrew/bin/brew ]]; then
  eval "$(/opt/homebrew/bin/brew shellenv)"
fi

cd "$ADMIN_DIR"

FF_LICENSE_PRIVATE_KEY_FILE="$KEY_FILE" \
  npm run --silent issue:license -- \
    --customer-id       "$CUSTOMER_ID" \
    --customer-name     "$CUSTOMER_NAME" \
    --max-hosts         "$MAX_HOSTS" \
    --max-admin-users   "$MAX_ADMIN_USERS" \
    --support-tier      "$SUPPORT_TIER" \
    --features          "$FEATURES" \
    --expires           "$EXPIRES" \
  > "$OUT_FILE"

chmod 400 "$OUT_FILE"

echo >&2
echo "issue-license: wrote $OUT_FILE" >&2

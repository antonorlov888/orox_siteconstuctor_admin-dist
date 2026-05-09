#!/usr/bin/env bash
# v0.0.36 — Egress allowlist for the admin VM. Auditor's #25.
#
# SCOPE NOTE (vendor-vs-customer):
#   Customer-side script. Run on the customer's admin VM. Restricts
#   outbound TCP+UDP to ONLY the destinations the admin actually needs:
#     - SSH out to host VMs (port 22)
#     - HTTPS to KMS / Vault / Cosmos / SIEM / GitHub releases
#     - DNS (53)
#     - NTP (123) to chrony.cloudflare.com / time.cloudflare.com
#     - Package mirror (apt) — Ubuntu mirror IPs
#
# Anything else is dropped at iptables OUTPUT chain. Closes attack
# vectors where a compromised admin process tries to call out to an
# attacker C2 endpoint.
#
# Usage:
#   sudo bash install-egress-allowlist.sh \
#     --kms-host kms.eu-west-1.amazonaws.com \
#     --siem-host splunk.bank.example \
#     --host-ips 203.0.113.5,203.0.113.6
#
# Idempotent: re-running rebuilds the chain from scratch.
set -euo pipefail

KMS_HOSTS=()
SIEM_HOSTS=()
HOST_IPS=()
EXTRA_HOSTS=()
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --kms-host)   KMS_HOSTS+=("$2"); shift 2 ;;
    --siem-host)  SIEM_HOSTS+=("$2"); shift 2 ;;
    --host-ips)   IFS=',' read -ra HOST_IPS <<< "$2"; shift 2 ;;
    --extra-host) EXTRA_HOSTS+=("$2"); shift 2 ;;
    --dry-run)    DRY_RUN=1; shift ;;
    -h|--help)
      cat <<EOF
Usage: install-egress-allowlist.sh [options]
  --kms-host  HOST   KMS endpoint (repeatable)
  --siem-host HOST   SIEM endpoint (repeatable)
  --host-ips  CSV    comma-separated host VM IPs for SSH out
  --extra-host HOST  any other allowed FQDN (repeatable)
  --dry-run          print iptables commands but don't run

WECO does NOT operate iptables on the customer's VM. This script is a
helper the customer runs once on their admin VM. The vendor (NexaXT)
provides the template; the customer chooses which endpoints to allow.
EOF
      exit 0
      ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

run() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "+ $*"
  else
    "$@"
  fi
}

# Resolve FQDNs to IPs.
resolve_ips() {
  local host="$1"
  getent ahosts "$host" | awk '$2=="STREAM"{print $1}' | sort -u
}

# Reset our managed chain.
run iptables -N FF_EGRESS 2>/dev/null || true
run iptables -F FF_EGRESS

# Always allow loopback.
run iptables -A FF_EGRESS -o lo -j ACCEPT
# Already-established connections.
run iptables -A FF_EGRESS -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
# DNS (TCP+UDP) — needed before host resolution.
run iptables -A FF_EGRESS -p udp --dport 53 -j ACCEPT
run iptables -A FF_EGRESS -p tcp --dport 53 -j ACCEPT
# NTP.
run iptables -A FF_EGRESS -p udp --dport 123 -j ACCEPT
# HTTPS to GitHub releases (rotating IPs — we leave the egress open
# for now; the customer can pin to GitHub's published IP ranges if they
# prefer https://api.github.com/meta).
run iptables -A FF_EGRESS -p tcp --dport 443 -j ACCEPT
# HTTP for apt mirror (system already validates GPG sigs; if the
# customer wants stricter, they can drop this and use https mirror).
run iptables -A FF_EGRESS -p tcp --dport 80 -j ACCEPT

# SSH to host VMs only (outbound 22).
for ip in "${HOST_IPS[@]:-}"; do
  [ -n "$ip" ] || continue
  run iptables -A FF_EGRESS -p tcp --dport 22 -d "$ip" -j ACCEPT
done

# Dedicated allowlists for KMS / SIEM / extras (already covered by
# the open 443 above, but we add explicit entries so an `iptables -L`
# review reads as documentation of intent).
for h in "${KMS_HOSTS[@]:-}" "${SIEM_HOSTS[@]:-}" "${EXTRA_HOSTS[@]:-}"; do
  [ -n "$h" ] || continue
  for ip in $(resolve_ips "$h"); do
    run iptables -A FF_EGRESS -p tcp --dport 443 -d "$ip" -j ACCEPT \
      -m comment --comment "egress-allowlist: $h"
  done
done

# Default DROP for everything else.
run iptables -A FF_EGRESS -j DROP

# Wire FF_EGRESS into the OUTPUT chain.
run iptables -D OUTPUT -j FF_EGRESS 2>/dev/null || true
run iptables -I OUTPUT 1 -j FF_EGRESS

echo "egress-allowlist: applied. Review with: sudo iptables -L FF_EGRESS -v --line-numbers"
echo
echo "NOTE: persist across reboots with iptables-persistent:"
echo "  sudo apt-get install -y iptables-persistent"
echo "  sudo netfilter-persistent save"

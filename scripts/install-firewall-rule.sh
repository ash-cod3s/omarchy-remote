#!/usr/bin/env bash
set -euo pipefail
# Adds narrowly scoped UFW rules for Omarchy Remote (local/private networks only).
# Allows TCP 5000 from RFC1918 ranges only. Does NOT disable/reset/modify other rules.
# Does not touch router/NAS settings.

PORT="${OMARCHY_REMOTE_PORT:-5000}"
COMMENT="Omarchy Remote LAN"
RANGES=("10.0.0.0/8" "172.16.0.0/12" "192.168.0.0/16")

if ! command -v ufw >/dev/null 2>&1; then
  echo "ufw not found; skipping firewall rule."
  exit 0
fi

SUDO=""
if [[ ${EUID:-$(id -u)} -ne 0 ]]; then
  SUDO="sudo"
fi

status="$($SUDO ufw status numbered 2>/dev/null || true)"

add_rule() {
  local range="$1"
  if echo "$status" | grep -E -q "${PORT}/tcp.*ALLOW IN.*${range}|${range}.*${PORT}"; then
    echo "Rule already present for ${range}"
    return 0
  fi
  echo "Adding UFW rule for ${range} -> tcp/${PORT}..."
  $SUDO ufw allow proto tcp from "${range}" to any port "${PORT}" comment "${COMMENT}"
}

# Remove old narrow/host-specific Omarchy Remote rule if present (legacy installs).
# This only removes a rule that matches the old Omarchy Remote pattern.
legacy_line="$($SUDO ufw status numbered 2>/dev/null | grep -E "192\.168\.1\.0/24.*${PORT}.*#.*Omarchy Remote" || true)"
if [[ -n "$legacy_line" ]]; then
  echo "Found legacy narrow Omarchy Remote rule; attempting safe removal by rule spec."
  $SUDO ufw delete allow proto tcp from 192.168.1.0/24 to any port "${PORT}" || true
  status="$($SUDO ufw status numbered 2>/dev/null || true)"
fi

for r in "${RANGES[@]}"; do
  add_rule "$r"
  status="$($SUDO ufw status numbered 2>/dev/null || true)"
done

echo
$SUDO ufw status verbose | sed -n '1,80p'

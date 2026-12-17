#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVICE="omarchy-remote.service"
UNIT="$HOME/.config/systemd/user/$SERVICE"

echo "== Omarchy Remote uninstall =="
echo "This stops/disables the user service. It does NOT delete data/ or certs/."

if systemctl --user list-unit-files | grep -q "$SERVICE"; then
  systemctl --user disable --now "$SERVICE" || true
fi

if [[ -f "$UNIT" ]]; then
  rm -f "$UNIT"
  systemctl --user daemon-reload || true
  echo "Removed: $UNIT"
else
  echo "Service unit not found: $UNIT"
fi

echo
echo "Left in place (by design):"
echo "  $ROOT/data   (pairing/device/runtime state)"
echo "  $ROOT/certs  (local TLS cert/key)"
echo
echo "To remove runtime state/certs manually (only if you are sure):"
echo "  rm -rf \"$ROOT/data\" \"$ROOT/certs\""

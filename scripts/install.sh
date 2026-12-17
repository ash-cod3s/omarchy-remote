#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${OMARCHY_REMOTE_PORT:-5000}"

echo "== Omarchy Remote installer (local network only) =="
echo "Root: $ROOT"

need_cmd() { command -v "$1" >/dev/null 2>&1 || { echo "Missing required command: $1" >&2; exit 1; }; }
need_cmd node
need_cmd npm
need_cmd openssl
need_cmd curl

echo "Node: $(node -v)"
echo "npm:  $(npm -v)"

cd "$ROOT"
echo
echo "Installing dependencies..."
if [[ -f package-lock.json ]]; then
  npm ci
else
  npm install
fi

echo
echo "Generating local TLS certificate (if missing)..."
bash "$ROOT/scripts/gen-cert.sh" || true

echo
echo "Installing user systemd service..."
bash "$ROOT/scripts/install-service.sh"

echo
echo "Optional firewall step (local/private networks only, no public exposure):"
echo "  sudo bash $ROOT/scripts/install-firewall-rule.sh"
echo
echo "Done. Check status with:"
echo "  bash $ROOT/scripts/omarchy-remote status"
echo "Then pair a phone with:"
echo "  bash $ROOT/scripts/omarchy-remote pair"

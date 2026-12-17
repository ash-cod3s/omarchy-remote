#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_DIR="$HOME/.config/systemd/user"
UNIT="$UNIT_DIR/omarchy-remote.service"
NODE_BIN="$(command -v node)"

mkdir -p "$UNIT_DIR"

# Get current display/session env values to bake into service as defaults.
HYPR_SIG="${HYPRLAND_INSTANCE_SIGNATURE:-}"
WAYLAND="${WAYLAND_DISPLAY:-wayland-1}"
XDG_RT="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
DBUS_ADDR="${DBUS_SESSION_BUS_ADDRESS:-unix:path=${XDG_RT}/bus}"

cat > "$UNIT" <<EOF
[Unit]
Description=Omarchy Remote (local LAN phone controller)
After=graphical-session.target network-online.target
Wants=network-online.target
PartOf=graphical-session.target

[Service]
Type=simple
WorkingDirectory=${ROOT}
ExecStart=${NODE_BIN} ${ROOT}/server/index.js
Restart=on-failure
RestartSec=3
Environment=NODE_ENV=production
Environment=HOME=${HOME}
Environment=XDG_RUNTIME_DIR=${XDG_RT}
Environment=DBUS_SESSION_BUS_ADDRESS=${DBUS_ADDR}
Environment=WAYLAND_DISPLAY=${WAYLAND}
Environment=HYPRLAND_INSTANCE_SIGNATURE=${HYPR_SIG}
# Optional: enable experimental local browser-extension bridge (disabled by default)
# Environment=OMARCHY_REMOTE_ENABLE_BRIDGE=true
# No root privileges. Runs as the logged-in desktop user.
NoNewPrivileges=true
PrivateTmp=false

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now omarchy-remote.service
echo "Installed and started: omarchy-remote.service"
systemctl --user --no-pager --full status omarchy-remote.service | sed -n '1,25p'

# Omarchy Remote

A local-network-only phone remote for an **Omarchy / Arch Linux + Hyprland** laptop.

This project started with a simple personal need: change YouTube Music from my phone without getting up. It is now a small foundation for more local-only Omarchy controls and features.

Omarchy Remote runs a small HTTPS server on your laptop and serves a mobile-friendly **Jade Horse** dashboard to a paired phone on the same private network (home Wi-Fi, office Wi-Fi, or phone hotspot). It is designed for trusted local use only.

> **Security model:** private LAN only. No cloud relay, no public exposure, no Tailscale integration, and no router port forwarding.

## Features

- **Dashboard (live):** battery, CPU/load, RAM, Wi-Fi/network, hostname, uptime (WebSocket + polling fallback)
- **Media controls (MPRIS):** play/pause, next/previous, seek ±10s, metadata, progress, artwork (safe local-art proxy)
  - Works with MPRIS-compatible players (e.g. Brave media sessions / YouTube Music in Brave, VLC)
- **Volume control:** PipeWire/WirePlumber volume slider + mute (`wpctl`)
- **Approved app launcher:** open allowlisted desktop apps only (no arbitrary shell command endpoint)
  - Includes Brave Browser and a YouTube Music launcher (opens `https://music.youtube.com/` in Brave)
- **Power controls:** suspend / restart / shutdown with explicit confirmation
- **Pairing & auth:** 6-digit one-time pairing code (10 min, rate-limited), hashed device tokens, HttpOnly+Secure cookie, WS auth, device revocation
- **Local-network hardening:** RFC1918/localhost-only client checks + Host/Origin validation

## What this project is (and is not)

**Is:** a personal LAN remote for a single-user Omarchy laptop.

**Is not:** an internet-facing remote admin panel. Do not expose it publicly.

## Requirements

- Omarchy / Arch Linux system with a user session (systemd --user)
- Node.js + npm
- `openssl` (for local TLS cert generation)
- `curl`
- `wpctl` (PipeWire/WirePlumber) for volume control
- `playerctl`/MPRIS players optional but recommended; backend uses `busctl` for MPRIS
- `nmcli`/`ip` (NetworkManager/iproute2) for network info
- `ufw` (optional, for firewall helper script)

## Quick start

```bash
# from the project directory
bash scripts/install.sh
bash scripts/omarchy-remote status
bash scripts/omarchy-remote pair
```

Then open the printed local URL on your phone (same Wi-Fi/hotspot), accept the local self-signed cert warning once, and enter the pairing code.

## Installation / Uninstall

See:
- [INSTALL.md](INSTALL.md)
- [docs/service.md](docs/service.md) *(if present)* / `systemd/omarchy-remote.service.example`

Uninstall (keeps `data/` and `certs/` by default):

```bash
bash scripts/uninstall.sh
```

## Usage (CLI)

```bash
bash scripts/omarchy-remote start
bash scripts/omarchy-remote stop
bash scripts/omarchy-remote status
bash scripts/omarchy-remote pair
bash scripts/omarchy-remote url
bash scripts/omarchy-remote revoke --all
bash scripts/omarchy-remote logs
```

## Pairing

- Pairing codes are generated locally and expire in 10 minutes.
- Pairing attempts are rate-limited.
- Device tokens are stored hashed on disk (`data/devices.json`, local runtime file; not committed).
- Revoke a device with `omarchy-remote revoke --all` (or a specific device ID).

See [docs/pairing.md](docs/pairing.md).

## Network / firewall

- The server binds to the detected private LAN IP (not public).
- Recommended firewall policy: allow TCP port `5000` **only** from RFC1918 ranges.
- Helper script (review before running): `scripts/install-firewall-rule.sh`

See [docs/network.md](docs/network.md).

## Supported features / limitations

- MPRIS controls depend on what the player exposes (Brave/YouTube Music usually exposes play/pause/next/prev/seek/metadata/art; playlist mutation is not exposed via MPRIS).
- The optional browser-extension bridge is **disabled by default** and experimental (local only). Enable only if you understand the risk.
- Power actions control the local machine. Shutdown cannot be reversed remotely without hardware support (e.g. WoL), which this project does not configure.

See [docs/troubleshooting.md](docs/troubleshooting.md).

## Screenshots

<p align="center">
  <img src="docs/screenshots/dashboard-mobile.webp" alt="Omarchy Remote dashboard on mobile" width="32%" />
  <img src="docs/screenshots/media-controls.webp" alt="Now Playing media controls" width="32%" />
  <img src="docs/screenshots/power-actions.webp" alt="Power actions panel" width="32%" />
</p>
<p align="center">
  <img src="docs/screenshots/quick-launch.webp" alt="Quick launch apps panel" width="32%" />
</p>

| Screenshot | What it shows |
|---|---|
| ![Dashboard](docs/screenshots/dashboard-mobile.webp) | **Dashboard** — live system status and Now Playing in the Jade Horse mobile UI. |
| ![Media controls](docs/screenshots/media-controls.webp) | **Media controls** — MPRIS playback controls, track progress, and volume. |
| ![Quick launch](docs/screenshots/quick-launch.webp) | **Quick launch** — approved app launchers (Brave, File Manager, Terminal, VLC, YouTube Music). |
| ![Power actions](docs/screenshots/power-actions.webp) | **Power actions** — suspend/restart/shutdown with explicit confirmations. |

> Screenshots are sanitized for public sharing (no personal IP/SSID/device identifiers).

## Security

Please read [SECURITY.md](SECURITY.md) before exposing this project to any network beyond a trusted LAN.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT — see [LICENSE](LICENSE).

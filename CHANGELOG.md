# Changelog

All notable changes to this project will be documented in this file.

## [0.1.0] - 2026-12-17

### Added
- Local-network-only Omarchy Remote dashboard (Jade Horse UI).
- HTTPS Express server with WebSocket live updates.
- Phone pairing flow (6-digit code, expiry, rate limiting) and hashed device-token auth.
- Media controls via MPRIS (`busctl`): play/pause/next/previous/seek/metadata/art.
- Volume control via PipeWire/WirePlumber (`wpctl`).
- Approved app launcher allowlist (including Brave and YouTube Music via Brave).
- Power actions (suspend/restart/shutdown) with explicit confirmation.
- System/network status panels and live activity panel.
- CLI (`omarchy-remote`) for start/stop/status/pair/url/revoke/logs.
- systemd user service install script and service template.
- Firewall helper script for RFC1918-only UFW rule.
- Release documentation (README, INSTALL, SECURITY, CONTRIBUTING, LICENSE).

### Security
- Local/private-network-only access checks (localhost + RFC1918; rejects Tailscale/public clients).
- Host/Origin validation for HTTP and WebSocket upgrade requests.
- Optional browser-extension bridge disabled by default.
- Sensitive runtime files (`data/`, `certs/`) excluded via `.gitignore`.

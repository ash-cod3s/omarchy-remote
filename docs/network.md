# Network & Firewall

## Local-network-only design

Omarchy Remote is intended for same-network access only:
- home Wi-Fi
- office/trusted Wi-Fi
- phone hotspot

It is **not** designed for public internet exposure.

## Binding behavior

- The server detects a private LAN IPv4 address at startup and binds to it.
- If LAN IP changes, the service exits so systemd can restart it and rebind.
- Localhost is allowed for local CLI/status/pair-code operations.

## Application-layer access rules

The server rejects requests unless the client IP is:
- `127.0.0.1` / `::1` (localhost), or
- RFC1918 private IPv4 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`)

Tailscale CGNAT/ULA addresses are explicitly rejected by the app.

It also validates request `Host`/`Origin` headers (defense-in-depth).

## Firewall (UFW) recommendation

Allow TCP `5000` only from private LAN ranges:

```bash
sudo bash scripts/install-firewall-rule.sh
```

The script:
- adds RFC1918 allow rules for port 5000
- does not reset/disable UFW
- does not modify unrelated rules (except an optional legacy narrow Omarchy Remote rule cleanup)
- does not configure router/NAT

## Do not do this

- Do not port-forward port 5000 on your router.
- Do not put Omarchy Remote behind a public reverse proxy.
- Do not expose it via cloud tunnels.

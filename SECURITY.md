# Security Policy

## Project security model

Omarchy Remote is designed for **trusted local/private network use only** by the owner of a single Omarchy Linux machine.

It is **not** intended to be exposed to the public internet.

### Built-in protections (current)

- Binds to a detected private LAN IP (HTTPS only; server refuses to start without TLS cert/key)
- Rejects non-private clients (allows localhost and RFC1918 private ranges only; rejects Tailscale/public clients at app layer)
- Pairing code flow: 6-digit code, 10-minute expiry, attempt limiting/blocking
- Device auth: random token, stored hashed on disk, HttpOnly + Secure cookie
- Auth required for control APIs and WebSocket upgrade
- Host/Origin validation (defense-in-depth)
- Rate limiting on sensitive endpoints (in-memory)
- App launcher uses an allowlist (no arbitrary shell command API)
- Power actions require explicit confirmation
- Optional browser-extension bridge is **disabled by default**

### Important limitations

- This is not a hardened internet-facing gateway.
- In-memory rate limits reset on restart.
- No built-in multi-user RBAC; paired devices are trusted control clients.
- The app can execute local user-session commands by design (media/volume/apps/power/system info). Treat LAN access as sensitive.
- Self-signed TLS certs require manual trust/acceptance on clients.

## Safe deployment rules

- Use only on trusted private networks (home Wi-Fi / personal hotspot).
- Do **not** port-forward the service from your router.
- Do **not** expose it behind a public reverse proxy.
- Do **not** publish `data/` or `certs/` contents.
- Revoke devices you no longer trust (`omarchy-remote revoke --all`).

## Reporting a vulnerability

If you find a security issue:

1. **Do not open a public GitHub issue** with exploit details.
2. Contact the maintainer privately first (use the repository's private security contact/channel if configured).
3. Include:
   - affected version/commit
   - impact and attack scenario
   - reproduction steps / proof of concept (minimal)
   - suggested mitigation (if any)

If no private channel is available yet, open a minimal issue asking for a private contact method **without** disclosing exploit details.

## Out of scope

- Public-internet deployment hardening
- Compromise of the already-trusted local machine or browser profile
- Physical access attacks
- Social engineering / user approving malicious pairing on an untrusted network

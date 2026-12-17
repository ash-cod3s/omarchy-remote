# Contributing

Thanks for your interest in improving Omarchy Remote.

## Scope

This project is intentionally small and local-network-focused. Good contributions usually:
- improve reliability on Omarchy/Arch + Hyprland setups
- improve security/privacy defaults
- improve portability (no hardcoded personal paths/IPs)
- improve docs and troubleshooting

Please avoid changes that make the project internet-facing by default.

## Development setup

```bash
npm ci
bash scripts/gen-cert.sh <your-lan-ip>   # if cert does not exist
node --check server/index.js
npm start
```

For local testing:

```bash
bash scripts/omarchy-remote status
bash scripts/omarchy-remote pair
```

## Safety rules

- Never commit `data/`, `certs/`, tokens, pairing records, logs, or personal screenshots.
- Do not add telemetry, cloud dependencies, or remote tunnel integrations.
- Keep app launch/power controls allowlisted and explicit.
- Preserve local-network-only defaults.

## Pull requests

- Describe the problem and the exact behavior change.
- Include test notes (what you ran, on which environment).
- Keep PRs focused and small.
- Update docs (`README.md`, `INSTALL.md`, `SECURITY.md`, etc.) when behavior changes.

## Reporting security issues

Do not open a public issue for sensitive security problems. See [SECURITY.md](SECURITY.md).

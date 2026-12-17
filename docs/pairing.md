# Pairing

## How pairing works

1. The server runs on the laptop (HTTPS, local LAN only).
2. You request a pairing code locally on the laptop (`omarchy-remote pair`).
3. The server generates a 6-digit code (expires in 10 minutes).
4. You open the local URL on your phone and enter the code.
5. On success, the server issues a random device token (stored hashed on disk) and sets an HttpOnly+Secure cookie.

## Security properties

- Pairing code is short-lived (10 min)
- Pairing attempts are rate-limited / temporarily blocked after repeated failures
- Token is random and only a hash is stored in `data/devices.json`
- Cookie is `HttpOnly`, `Secure`, `SameSite=Lax`
- Control APIs and WebSocket require an authenticated device

## Common commands

```bash
bash scripts/omarchy-remote pair
bash scripts/omarchy-remote status
bash scripts/omarchy-remote revoke --all
bash scripts/omarchy-remote revoke <device-id>
```

## Notes

- `data/devices.json` contains local pairing state (sensitive). Do not commit it.
- Revoking devices invalidates future access for those tokens.
- If you suspect exposure, revoke all devices and regenerate pairing.

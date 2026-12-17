# Omarchy Remote Browser Extension (Experimental, Optional)

This optional extension was a scaffold for richer YouTube Music queue/playlist integration.

## Status
- **Disabled by default** in Omarchy Remote server (`OMARCHY_REMOTE_ENABLE_BRIDGE=true` required).
- Experimental / incomplete. The core remote uses MPRIS and works without this extension.
- Local-network-only. Never expose the bridge publicly.

## If you explicitly enable it (local only)
1. Set `OMARCHY_REMOTE_ENABLE_BRIDGE=true` for the server (user service env) and restart.
2. Load unpacked extension in Brave/Chrome from `browser-extension/`.
3. Open the extension popup and set the server base URL (e.g. `https://<LAN-IP>:5000`).
4. Get the local bridge token from the laptop (local request only): `GET /api/bridge/token`.
5. Paste token into extension popup and save.

## Security notes
- Bridge token is sensitive; do not commit or share it.
- The bridge only accepts localhost/LAN requests and requires the token.
- Queue/playlist DOM integration is not complete/reliable across YouTube Music UI changes.

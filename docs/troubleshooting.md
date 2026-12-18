# Troubleshooting

## Service not reachable on phone

- Confirm laptop and phone are on the same network (Wi-Fi or phone hotspot).
- Check service status:
  ```bash
  bash scripts/omarchy-remote status
  bash scripts/omarchy-remote logs
  ```
- Confirm the URL uses the current LAN IP: `bash scripts/omarchy-remote url`
- If the service is healthy but the phone says "site can't be reached", refresh stale LAN device mappings (ARP):
  ```bash
  bash scripts/omarchy-remote fix-network
  ```
  Or refresh just the phone's IP (faster): `bash scripts/omarchy-remote fix-network 192.168.1.2`
- If firewall is enabled, allow only private LAN ranges to TCP 5000:
  ```bash
  sudo bash scripts/install-firewall-rule.sh
  ```

## Certificate warning / HTTPS error

The app uses a local self-signed certificate.
- Accept the warning on first use (trusted local network only), or install the local cert.
- Phones using randomized private Wi-Fi MAC addresses can leave stale mappings. Disable "Private Wi-Fi Address" for this network on the phone to prevent it.
- If LAN IP changed, regenerate cert:
  ```bash
  rm -f certs/server.crt certs/server.key certs/openssl.cnf
  bash scripts/gen-cert.sh
  systemctl --user restart omarchy-remote.service
  ```

## Pairing code says "No active pairing code"

Generate a new code on the laptop:

```bash
bash scripts/omarchy-remote pair
```

## Media controls do not work

- Ensure the player is MPRIS-compatible and running in the same user session.
- For Brave/YouTube Music, start playback in Brave first.
- Check `playerctl -l` / MPRIS presence on the laptop.
- The UI only supports real MPRIS actions (no fake playlist management).

## Volume control does not work

- Verify PipeWire/WirePlumber is running.
- Test locally: `wpctl get-volume @DEFAULT_AUDIO_SINK@`

## App launcher does not show an app

The launcher is allowlist-based and only shows apps detected as installed. This is intentional for safety.

## After IP/network change

The service rebinds to the detected LAN IP. If it doesn't reconnect:

```bash
systemctl --user restart omarchy-remote.service
bash scripts/omarchy-remote url
```

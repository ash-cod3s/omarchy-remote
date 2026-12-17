# Install Omarchy Remote

## Scope / safety

Omarchy Remote is designed for **local private-network use only** (same Wi-Fi / hotspot). Do not expose it to the public internet.

The installer/scripts in this repo:
- install Node dependencies
- generate a local self-signed TLS cert (if missing)
- install/enable a **user** systemd service
- optionally print a firewall command you can run manually

They do **not** modify router settings, NAS settings, or unrelated system services.

## Prerequisites

- Omarchy / Arch Linux (user session)
- `node` (recommended: current LTS) and `npm`
- `openssl`
- `curl`
- Optional but recommended: `qrencode` (QR in terminal for pairing URL)
- Optional: `ufw` (firewall helper)

## 1. Get the code

Clone/copy the project to a directory on the laptop you want to control (example):

```bash
mkdir -p ~/Projects
cd ~/Projects
# git clone <your-fork-url> omarchy-remote
cd omarchy-remote
```

## 2. Install (recommended)

```bash
bash scripts/install.sh
```

This will:
1. run `npm ci` (or `npm install` if no lockfile)
2. generate `certs/server.crt` + `certs/server.key` locally if missing
3. install and start `~/.config/systemd/user/omarchy-remote.service`

## 3. Firewall (recommended, local LAN only)

Review and apply the helper script (requires admin):

```bash
sudo bash scripts/install-firewall-rule.sh
```

This allows TCP `5000` **only** from RFC1918 private ranges:
- `10.0.0.0/8`
- `172.16.0.0/12`
- `192.168.0.0/16`

It does not reset UFW and does not open public access.

## 4. Pair your phone

```bash
bash scripts/omarchy-remote status
bash scripts/omarchy-remote pair
```

- Open the printed `https://<LAN-IP>:5000` URL on your phone (same network).
- Accept the self-signed certificate warning once (or install the generated cert if you prefer).
- Enter the 6-digit code.

## 5. Service management

```bash
bash scripts/omarchy-remote start
bash scripts/omarchy-remote stop
bash scripts/omarchy-remote status
bash scripts/omarchy-remote logs
```

## Manual install (advanced)

```bash
npm ci
bash scripts/gen-cert.sh
bash scripts/install-service.sh
```

## Uninstall

```bash
bash scripts/uninstall.sh
```

The uninstall script stops/disables the user service and removes only the service unit. It **keeps** `data/` and `certs/` unless you remove them manually.

## TLS certificate note

The app uses a local self-signed certificate. When your LAN IP changes, regenerate the cert so the SAN matches:

```bash
rm -f certs/server.crt certs/server.key certs/openssl.cnf
bash scripts/gen-cert.sh
systemctl --user restart omarchy-remote.service
```

(Do this only on your own machine; do not commit certs/keys.)

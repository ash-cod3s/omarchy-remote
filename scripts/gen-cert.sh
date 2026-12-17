#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="$ROOT/certs"
CERT="$CERT_DIR/server.crt"
KEY="$CERT_DIR/server.key"

detect_ip() {
  local iface ip
  iface=$(ip -4 route show default 2>/dev/null | awk '/default/ {print $5; exit}')
  if [[ -n "${iface:-}" ]]; then
    ip=$(ip -4 -o addr show dev "$iface" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -n1 || true)
  fi
  if [[ -z "${ip:-}" ]]; then
    ip=$(ip -4 -o addr show 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | grep -E '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)' | head -n1 || true)
  fi
  echo "${ip:-}"
}

IP="${1:-$(detect_ip)}"
HOSTNAME_LOCAL="omarchy-remote.local"

mkdir -p "$CERT_DIR"
chmod 700 "$CERT_DIR"

if [[ -f "$CERT" && -f "$KEY" ]]; then
  echo "Certificate already exists:"
  echo "  $CERT"
  echo "  $KEY"
  echo "Delete them if you want to regenerate (recommended when LAN IP changes)."
  exit 0
fi

if [[ -z "$IP" ]]; then
  echo "Could not detect a private LAN IP. Pass it explicitly: bash scripts/gen-cert.sh <LAN_IP>" >&2
  exit 1
fi

OPENSSL_CONF="$CERT_DIR/openssl.cnf"
cat > "$OPENSSL_CONF" <<EOF
[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
x509_extensions = v3_req

[dn]
C = IN
ST = Local
L = Home
O = Omarchy Remote
CN = ${HOSTNAME_LOCAL}

[v3_req]
subjectAltName = @alt_names
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth

[alt_names]
DNS.1 = ${HOSTNAME_LOCAL}
DNS.2 = omarchy.local
IP.1 = ${IP}
IP.2 = 127.0.0.1
EOF

openssl req -x509 -nodes -newkey rsa:2048 \
  -keyout "$KEY" \
  -out "$CERT" \
  -days 825 \
  -config "$OPENSSL_CONF" >/dev/null 2>&1

chmod 600 "$KEY"
chmod 644 "$CERT"

echo "Generated TLS certificate:"
echo "  Cert: $CERT"
echo "  Key:  $KEY"
echo "  Primary IP SAN: ${IP}"
echo
echo "Phone trust note:"
echo "  This is a local self-signed cert. On first open you may need to accept the warning, or install certs/server.crt as a trusted certificate (advanced)."

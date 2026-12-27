#!/bin/sh
# Create a self-signed certificate at startup; phones only allow the camera over HTTPS.
# It lives in the container only, so a new container gets a new certificate.
set -eu
dir=/tmp/tls

if openssl x509 -checkend 86400 -noout -in "$dir/cert.pem" >/dev/null 2>&1; then
    exit 0
fi

mkdir -p "$dir"
umask 077
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=digichess" \
    -addext "subjectAltName=DNS:localhost,IP:127.0.0.1${LAN_IP:+,IP:$LAN_IP}" \
    -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
echo "Created a self-signed certificate in $dir"

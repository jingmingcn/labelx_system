#!/bin/sh
set -eu
umask 077
ip=${1:?Specify the private LAN IPv4 address}
case "$ip" in *[!0-9.]*|'') exit 1;; esac
name="$(scutil --get LocalHostName | tr '[:upper:]' '[:lower:]').local"
case "$name" in *[!a-z0-9.-]*|.local) exit 1;; esac
target="$HOME/.config/voxel-local/https"
if [ -e "$target" ]; then
  echo 'Certificate directory already exists. Back it up and rename it before rotating certificates.' >&2
  exit 1
fi
mkdir -p "$HOME/.config/voxel-local"
tmp="$(mktemp -d "$HOME/.config/voxel-local/.issuance.XXXXXXXX")"
trap 'rm -f "$tmp/issuer.key" "$tmp/server.csr" "$tmp/extensions"' EXIT
cd "$tmp"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -sha256 -days 365 \
  -keyout issuer.key -out Voxel-LAN-CA.crt -subj "/CN=Voxel LAN $name" \
  -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign'
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -keyout server.key \
  -out server.csr -subj "/CN=$name"
cat > extensions <<EXT
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=DNS:$name,IP:$ip
EXT
openssl x509 -req -in server.csr -CA Voxel-LAN-CA.crt -CAkey issuer.key -days 180 -sha256 -extfile extensions -out server.crt
openssl verify -purpose sslserver -verify_ip "$ip" -CAfile Voxel-LAN-CA.crt server.crt
openssl verify -purpose sslserver -verify_hostname "$name" -CAfile Voxel-LAN-CA.crt server.crt
openssl x509 -in Voxel-LAN-CA.crt -noout -fingerprint -sha256
openssl x509 -in server.crt -noout -enddate
printf '%s\n%s\n' "$ip" "$name" > hosts
rm -f issuer.key server.csr extensions
mv "$tmp" "$target"

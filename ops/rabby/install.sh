#!/bin/sh
# Install only after the isolated Contabo checks, on the ARQ public RPC host.
set -eu
test "$(id -u)" = 0
root=/opt/arq-rabby
unit=/etc/systemd/system/arq-rabby.service
site=$(readlink -f /etc/nginx/sites-enabled/arq-public)
test -f "$site"
test ! -e "$root"
test ! -e "$unit"
test "$(grep -c 'location = /v1/transactions {' "$site")" = 1
nginx -t
work=$(mktemp -d)
cp -p "$site" "$work/original"
rollback(){
  cp -p "$work/original" "$site"
  nginx -t && systemctl reload nginx
  systemctl disable --now arq-rabby.service || true
  if [ -e "$unit" ]; then mv "$unit" "$work/unit"; fi
  if [ -e "$root" ]; then mv "$root" "$work/stopped"; fi
  systemctl daemon-reload
  echo "Rolled back. Saved files in $work" >&2
}
trap rollback EXIT
install -d -m 0755 "$root"
install -m 0755 rabby-view "$root/"
install -m 0644 server.cjs watch.hex voting.bin location.conf watch.css watch.js index.html arq.png "$root/"
install -m 0644 arq-rabby.service "$unit"
systemctl daemon-reload
systemctl enable --now arq-rabby.service
probe(){
 curl -fsS --max-time 3 -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' "$@" | grep -q '"result":"0x415251"'
}
for i in $(seq 1 15); do
 if probe http://127.0.0.1:18792/rabby/rpc 2>/dev/null; then break; fi
 sleep 1
done
probe http://127.0.0.1:18792/rabby/rpc
sed -i '/location = \/v1\/transactions {/i\    include /opt/arq-rabby/location.conf;' "$site"
nginx -t
systemctl reload nginx
sleep 1
host=vmi3773799.contaboserver.net
probe --resolve "$host:443:127.0.0.1" "https://$host/rabby/rpc"
curl -fsS --resolve "$host:443:127.0.0.1" "https://$host/rabby/" | grep -q 'Watch ARQ in Rabby'
curl -fsS --resolve "$host:443:127.0.0.1" "https://$host/v1/status" | grep -q 'category5_from_height'
trap - EXIT
echo "ARQ Watch ready. Original nginx file in $work"

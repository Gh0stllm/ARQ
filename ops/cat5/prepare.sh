#!/bin/bash
set -euo pipefail
base=/opt/arq-cat5
state=/var/lib/arq-chain
data=/var/lib/arq-cat5
src=$(cd "$(dirname "$0")" && pwd)
install -d -m 755 "$base" "$base/public" "$base/checkpoint" "$data" "$data/replay" "$data/replay/genesis" "$data/replay/public"
install -m 755 "$src/arq-cat5" "$src/inspect" "$base/"
install -m 644 "$src/proof.py" "$base/"
getent group arq-c5-wire >/dev/null || groupadd --system arq-c5-wire
for id in rx 0 1 2 3; do
  id "arq-c5-$id" >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "arq-c5-$id"
done
install -d -o arq-c5-rx -g arq-c5-rx -m 700 "$data/received"
install -m 644 "$state/genesis/snapshot" "$data/replay/genesis/"
install -m 644 "$state/public"/{vote,peer}-{0,1,2,3} "$data/replay/public/"
for i in 0 1 2 3; do
  seat="$data/seat-$i"
  install -d -m 700 -o "arq-c5-$i" -g "arq-c5-$i" "$seat"
  if [ ! -d "$seat/keys" ]; then runuser -u "arq-c5-$i" -- "$base/arq-cat5" keygen "$seat/keys"; fi
  install -m 644 "$seat/keys/key.pub" "$base/public/$i.pub"
  install -d -m 755 "$data/replay/val-$i/blocks"
  install -m 644 "$state/val-$i/blocks/"{1,2,3} "$data/replay/val-$i/blocks/"
done
for i in 0 1 2 3; do
  msg="$data/seat-$i/enrollment"
  python3 -B "$base/proof.py" enrollment "$i" > "$msg.next"
  if [ -f "$msg" ]; then cmp "$msg" "$msg.next"; else mv "$msg.next" "$msg"; fi
  if [ ! -f "$base/public/$i.sig" ]; then
    "$base/arq-cat5" enroll "$state/val-$i/vote.arqkey" "$msg" "$base/public/$i.sig"
    chmod 644 "$base/public/$i.sig"
  fi
done
python3 -B "$base/proof.py" manifest > "$base/public/roster.json"
install -m 644 "$src/arq-cat5-receive.service" "$src/arq-cat5-send@.service" /etc/systemd/system/
systemctl daemon-reload
systemctl start arq-cat5-receive

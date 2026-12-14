#!/bin/sh
# Start with the original unit stopped. Reuse only that isolated ledger.
set -eu
umask 077
id=$1
case "$id" in ''|*[!a-z0-9]*) exit 2;; esac
test "${#id}" -le 12
test "$(id -u)" = 0
name=arq-compare-$id
parent=$2
case "$parent" in ''|*[!a-f0-9]*) exit 2;; esac
test "${#parent}" -eq 64
test -d "/var/lib/$name"
test "$(systemctl show "$name" -p ActiveState --value)" = inactive
test -s series.py
tar -cf - series.py | systemd-run --quiet --pipe --collect --wait \
  --unit="$name" -p StateDirectory="$name" -p StateDirectoryMode=0700 \
  -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p UMask=0077 \
  -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes \
  -p PrivateDevices=yes -p CPUQuota=800% -p CPUWeight=5 -p IOWeight=5 \
  -p MemoryMax=24G -p MemorySwapMax=0 -p TasksMax=144 -p RuntimeMaxSec=2700 \
  -p Nice=15 -p LimitCORE=0 -p IPAddressDeny=any -p IPAddressAllow=localhost \
  -p 'InaccessiblePaths=-/var/lib/arq-chain -/var/lib/arq-cat5 -/var/lib/arq-public -/var/lib/arq-standby-v1 -/var/lib/arq-instant-standby-v1' \
  /bin/sh -ec 'cd "$STATE_DIRECTORY"; tar -xf - --no-same-owner; exec python3 -Bu series.py "$1"' run "$parent"

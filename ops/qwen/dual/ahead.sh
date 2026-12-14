#!/bin/sh
# Start with the original unit stopped. Reuse only that isolated ledger.
set -eu
umask 077
case "$1" in 2|3) ;; *) exit 2 ;; esac
name=arq-compare-test$1
test -d "/var/lib/$name"
test "$(systemctl show "$name" -p ActiveState --value)" = inactive
case "$2" in ''|*[!0-9a-f]*) exit 2 ;; esac
test "${#2}" -eq 64
phase=${3:-overlap}
case "$phase" in overlap|priority) ;; *) exit 2 ;; esac
test -s prior.json
tar -cf - ahead.py pace.py prior.json | systemd-run --quiet --pipe --collect --wait \
  --unit="$name" -p StateDirectory="$name" -p StateDirectoryMode=0700 \
  -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p UMask=0077 \
  -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes \
  -p PrivateDevices=yes -p CPUQuota=1600% -p CPUWeight=5 -p IOWeight=5 \
  -p MemoryMax=30G -p MemorySwapMax=0 -p TasksMax=144 -p RuntimeMaxSec=2700 \
  -p Nice=15 -p LimitCORE=0 -p IPAddressDeny=any -p IPAddressAllow=localhost \
  -p 'InaccessiblePaths=-/var/lib/arq-chain -/var/lib/arq-cat5 -/var/lib/arq-public -/var/lib/arq-standby-v1 -/var/lib/arq-instant-standby-v1' \
  /bin/sh -ec 'cd "$STATE_DIRECTORY"; tar -xf - --no-same-owner; exec python3 -Bu ahead.py "$1" "$2" "$3"' run "$1" "$2" "$phase"

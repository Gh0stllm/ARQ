#!/bin/sh
# On an idle staging machine only. Supply the private candidate and a
# runtime directory containing model.gguf, runtime.tgz and deps/.
set -eu
umask 077
id=$1
case "$id" in ''|*[!a-z0-9]*) exit 2;; esac
test "${#id}" -le 12
test "$(id -u)" = 0
name=arq-compare-$id
test ! -e "/var/lib/$name"
test -s candidate.tgz
test -d runtime
# A private network lets the four validator processes reach only their
# loopback inference workers. Nothing under the live ledger is mounted.
tar -cf - runtime candidate.tgz | systemd-run --quiet --pipe --collect --wait \
  --unit="$name" -p StateDirectory="$name" -p StateDirectoryMode=0700 \
  -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p UMask=0077 \
  -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes \
  -p PrivateDevices=yes -p CPUQuota=800% -p CPUWeight=5 -p IOWeight=5 \
  -p MemoryMax=24G -p MemorySwapMax=0 -p TasksMax=144 -p RuntimeMaxSec=2700 \
  -p Nice=15 -p LimitCORE=0 -p IPAddressDeny=any -p IPAddressAllow=localhost \
  -p 'InaccessiblePaths=-/var/lib/arq-chain -/var/lib/arq-cat5 -/var/lib/arq-public -/var/lib/arq-standby-v1 -/var/lib/arq-instant-standby-v1' \
  /bin/sh -ec 'cd "$STATE_DIRECTORY"; tar -xf - --no-same-owner; tar -xzf candidate.tgz --no-same-owner; python3 -Bu exercise.py; cat /sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)/memory.peak > memory-peak'

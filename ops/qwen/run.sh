#!/bin/bash
# Run from an isolated root-owned bundle. New run IDs prevent evidence reuse.
set -euo pipefail
cd "$(dirname "$0")"
id=${1:?unique run ID}
count=${2:?jobs}
cpus=${3:?CPU percent}
[[ $id =~ ^[a-z0-9]{1,18}$ && $count =~ ^[0-9]+$ && $cpus =~ ^[0-9]+$ ]]
((count > 0 && count <= 48 && cpus >= 100 && cpus <= 400))
lanes=8-11
if ((cpus <= 200)); then lanes=10-11; fi
name=arq-qwen-$id
guard=$name-guard.service
[[ ! -e /var/lib/$name ]]
common=(-p PrivateNetwork=yes -p NoNewPrivileges=yes -p ProtectHome=yes -p ProtectSystem=strict
        -p PrivateDevices=yes -p ProtectKernelTunables=yes -p ProtectControlGroups=yes
        -p 'InaccessiblePaths=/var/lib/arq-chain -/etc/letsencrypt -/var/lib/arq-ai-stage'
        -p 'CapabilityBoundingSet=' -p TimeoutStopSec=3s -p UMask=0077)
systemd-run --unit="$guard" "${common[@]}" -p User=arq-rpc -p Type=notify -p WatchdogSec=4s \
    -p RuntimeMaxSec=600 -p RestrictAddressFamilies=AF_UNIX -p MemoryMax=256M \
    /usr/bin/python3 -B -u "$PWD/guard.py"
systemd-run --unit="$name" "${common[@]}" -p BindsTo="$guard" -p After="$guard" \
    -p DynamicUser=yes -p RuntimeDirectory="$name" -p StateDirectory="$name" \
    -p PrivateTmp=yes -p "BindReadOnlyPaths=$(realpath ../..):/opt/arq-qwen-trial" -p 'InaccessiblePaths=/var/lib/arq-public /opt/arq-cat5' \
    -p RuntimeMaxSec=540 -p AllowedCPUs="$lanes" -p CPUWeight=5 -p CPUQuota="$cpus%" \
    -p IOWeight=5 -p Nice=15 -p MemoryMax=6G -p MemorySwapMax=0 -p TasksMax=120 \
    -p 'RestrictAddressFamilies=AF_INET AF_UNIX' -p IPAddressDeny=any -p IPAddressAllow=localhost \
    -p Type=exec /usr/bin/python3 -B -u /opt/arq-qwen-trial/ops/qwen/stress.py "$count"

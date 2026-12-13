#!/bin/sh
# Feed an ephemeral fixture over SSH to a low-priority, network-isolated unit.
set -eu
test "$#" -ge 2
file=$1
shift
exec "$@" "systemctl is-active --quiet arq-qwen-guard.service && systemd-run --quiet --pipe --collect --wait -p BindsTo=arq-qwen-guard.service -p After=arq-qwen-guard.service -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes -p PrivateDevices=yes -p AllowedCPUs=6-9 -p CPUQuota=400% -p CPUWeight=5 -p IOWeight=5 -p MemoryMax=3G -p TasksMax=80 -p RuntimeMaxSec=240 -p Nice=15 -p InaccessiblePaths='/var/lib/arq-chain /run/arq-admission /var/lib/arq-cat5 -/run/arq-qwen /var/lib/arq-public -/etc/letsencrypt' /bin/sh -ec 'cd /tmp;umask 077;tar --no-same-owner -xzf -;exec python3 -u trial.py'" < "$file"

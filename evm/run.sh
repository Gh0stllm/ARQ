#!/bin/sh
# Usage: sh evm/run.sh /private/fleet/evm.tgz ssh staging
set -eu
test "$#" -ge 2
file=$1
shift
exec "$@" "systemd-run --quiet --pipe --collect --wait -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes -p CPUQuota=800% -p CPUWeight=20 -p MemoryMax=4G -p TasksMax=64 -p RuntimeMaxSec=420 -p Nice=10 -p IOWeight=20 -p InaccessiblePaths='/var/lib/arq-chain /run/arq-admission /var/lib/arq-cat5' /bin/sh -ec 'cd /tmp; umask 077; tar -xzf -; exec python3 -u trial.py'" < "$file"

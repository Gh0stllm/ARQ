#!/bin/sh
set -eu
package=$1
shift
jobs=${ARQ_AI_JOBS:-3}
case "$jobs" in [1-9]|10) ;; *) exit 2;; esac
exec "$@" "systemd-run --quiet --pipe --collect --wait -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes -p CPUQuota=700% -p CPUWeight=20 -p MemoryMax=3G -p TasksMax=64 -p RuntimeMaxSec=600 -p Nice=10 -p IOWeight=20 -p InaccessiblePaths=/var/lib/arq-chain /bin/sh -ec 'cd /tmp; umask 077; tar -xzf -; exec python3 -u run.py $jobs'" < "$package"

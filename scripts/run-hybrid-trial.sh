#!/bin/sh
# Execute a freshly generated private fixture using an existing SSH command.
# Example: sh scripts/run-hybrid-trial.sh /private/path/hybrid.tgz ssh staging
set -eu
if [ "$#" -lt 2 ]; then
    echo 'Expected a private hybrid.tgz path and an SSH command' >&2
    exit 2
fi
package=$1
shift
test -f "$package"
size=${ARQ_TRIAL_BATCH:-10000}
peak=${ARQ_TRIAL_PEAK:-10000}
for n in "$size" "$peak"; do
    case "$n" in ''|*[!0-9]*) exit 2;; esac
done
exec "$@" "systemd-run --quiet --pipe --collect --wait -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes -p CPUQuota=800% -p CPUWeight=20 -p MemoryMax=4G -p TasksMax=64 -p RuntimeMaxSec=420 -p Nice=10 -p IOWeight=20 -p InaccessiblePaths=/var/lib/arq-chain /bin/sh -ec 'cd /tmp; umask 077; tar -xzf -; exec python3 -u run.py $size $peak'" < "$package"

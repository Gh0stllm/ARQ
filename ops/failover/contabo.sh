#!/bin/bash
# Run on the staging host as administrator. The worker itself is unprivileged.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
test -f trial.tgz
last=${1:-35}
delay=${2:-40}
[[ $last =~ ^[0-9]{2,3}$ && $delay =~ ^[0-9]{1,3}$ ]]
# PrivateTmp is disposable. Never use this fixture with a real validator.
(cat trial.tgz; tar -czf - peer.py trial.py) |
  systemd-run --collect --wait --pipe -p DynamicUser=yes -p PrivateNetwork=yes \
    -p PrivateTmp=yes -p CPUQuota=400% -p MemoryMax=2G -p Nice=12 \
    -p RuntimeMaxSec=800 -p NoNewPrivileges=yes \
    /bin/sh -ec 'cd /var/tmp; mkdir quorum; cd quorum; tar -ixzf -; exec python3 -B -u trial.py "$1" "$2"' trial "$last" "$delay"

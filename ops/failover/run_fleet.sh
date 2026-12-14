#!/bin/bash
# Start one private staging bundle on one designated server. No boot service.
set -euo pipefail
umask 077
[[ $# == 7 ]] || { echo "Usage: bash run_fleet.sh HOST_INDEX START_UNIX BUNDLE SHA256 IP0 IP1 IP2" >&2; exit 2; }
host=$1
epoch=$2
bundle=$3
expected=$4
shift 4
[[ $host =~ ^[012]$ && $epoch =~ ^[0-9]{10}$ && $expected =~ ^[a-f0-9]{64}$ ]]
[[ -f "$bundle" && ! -L "$bundle" ]]
[[ $(sha256sum < "$bundle" | cut -d' ' -f1) == "$expected" ]]
python3 - "$epoch" "$@" <<'PY'
import ipaddress, sys, time
ips=set(map(ipaddress.IPv4Address,sys.argv[2:]))
if len(ips)!=3 or not 5<int(sys.argv[1])-time.time()<3600:
    raise SystemExit('Need three different peers and a near-future epoch')
PY
[[ $(timedatectl show -p NTPSynchronized --value) == yes ]]
quota=750
if [[ $host == 0 ]]; then quota=500; fi
# Do not interleave systemd statistics with certificate bytes on stdout.
exec systemd-run --quiet --unit="arq-stage12-$epoch" --collect --wait --pipe \
    -p DynamicUser=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes \
    -p NoNewPrivileges=yes -p 'RestrictAddressFamilies=AF_INET AF_UNIX' \
    -p IPAddressDeny=any -p "IPAddressAllow=$* 127.0.0.0/8" \
    -p "CPUQuota=$quota%" -p MemoryMax=2G -p Nice=10 -p RuntimeMaxSec=280 \
    -p UMask=0077 -p LimitCORE=0 \
    /bin/sh -ec 'cd /var/tmp; mkdir fleet; cd fleet; tar -xzf -; exec python3 -B -u fleet_host.py "$1" "$2"' \
    arq-stage "$host" "$epoch" < "$bundle"

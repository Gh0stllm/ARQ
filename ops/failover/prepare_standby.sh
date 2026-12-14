#!/bin/bash
# Provision only inactive, locally generated validator keys on a new host.
# The only output is a stream of fixed-size public policies, never a key archive.
set -euo pipefail
umask 077
ulimit -c 0
[[ $# == 4 && $(id -u) == 0 && $(hostname -s) == "$1" ]]
[[ "$2" == 4 || "$2" == 8 ]]
[[ "$3" =~ ^[0-9a-f]{64}$ && "$4" =~ ^[0-9a-f]{64}$ ]]
printf '%s  arq-cat5\n%s  arq-wallet\n' "$3" "$4" | sha256sum --check --status -
root=/var/lib/arq-standby-v1
exec 9>/run/arq-standby-provision.lock
flock -n 9
if [[ ! -e "$root" && ! -L "$root" ]]; then
    temp=$(mktemp -d /var/lib/.arq-standby.XXXXXXXX)
    printf '%s\n' "$2" > "$temp/start"
    for ((i=$2;i<$2+4;++i)); do
        seat="$temp/seat-$i"
        mkdir -m 700 "$seat"
        for key in vote peer; do
            ./arq-wallet keygen ml "$seat/$key.arqkey" >/dev/null
            ./arq-wallet export-policy "$seat/$key.arqkey" "$seat/$key.pub" >/dev/null
        done
        ./arq-cat5 keygen "$seat/category" >/dev/null
    done
    sync -f "$temp"
    mv -T --no-clobber "$temp" "$root"
    sync -f "$root"
fi
[[ -d "$root" && ! -L "$root" && $(stat -c '%u:%a' "$root") == 0:700 && $(cat "$root/start") == "$2" ]]
for ((i=$2;i<$2+4;++i)); do
    seat="$root/seat-$i"
    [[ -d "$seat" && ! -L "$seat" && ! -L "$seat/category" ]]
    for key in vote.arqkey peer.arqkey category/key.sec; do
        [[ -s "$seat/$key" && ! -L "$seat/$key" && $(stat -c '%u:%a' "$seat/$key") == 0:600 ]]
    done
    for key in vote.pub peer.pub category/key.pub; do
        size=1953
        if [[ "$key" == category/key.pub ]]; then size=2656; fi
        [[ -f "$seat/$key" && ! -L "$seat/$key" && $(stat -c %s "$seat/$key") == "$size" ]]
        cat "$seat/$key"
    done
done

#!/bin/bash
# Local transport keys only. Neither signatures nor funds are authorized by these keys.
set -euo pipefail
umask 077
ulimit -c 0
[[ $(id -u) == 0 && $# == 2 && $(hostname -s) == "$1" && "$2" =~ ^[012]$ ]]
base=/etc/arq-transport-v1
exec 9>/run/arq-transport-setup.lock
flock -n 9
if [[ ! -e "$base" && ! -L "$base" ]];then
    folder=$(mktemp -d /etc/.arq-transport.XXXXXXXX)
    printf '%s\n' "$2" > "$folder/group"
    for ((i=4*$2;i<4*$2+4;i++)); do
        openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -x509 -days 365 \
            -subj "/CN=arq-seat-$i" -keyout "$folder/seat-$i.key" -out "$folder/seat-$i.pem" \
            -addext 'basicConstraints=critical,CA:FALSE' \
            -addext 'extendedKeyUsage=serverAuth,clientAuth' \
            -addext 'keyUsage=critical,digitalSignature' 2>/dev/null
    done
    sync -f "$folder"
    mv -T --no-clobber "$folder" "$base"
    sync -f "$base"
fi
[[ -d "$base" && ! -L "$base" && $(stat -c '%u:%a' "$base") == 0:700 && $(cat "$base/group") == "$2" ]]
for ((i=4*$2;i<4*$2+4;i++)); do
    key=$base/seat-$i.key
    crt=$base/seat-$i.pem
    for f in "$key" "$crt";do
        [[ -f "$f" && ! -L "$f" && $(stat -c '%u:%a' "$f") == 0:600 ]]
    done
    openssl x509 -in "$crt" -checkend 604800 -noout >/dev/null
    [[ $(openssl x509 -in "$crt" -noout -subject -nameopt RFC2253) == "subject=CN=arq-seat-$i" ]]
    cmp <(openssl pkey -in "$key" -pubout) <(openssl x509 -in "$crt" -noout -pubkey)
    openssl x509 -in "$crt" -outform PEM
done

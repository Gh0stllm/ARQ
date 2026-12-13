#!/bin/sh
set -eu
bin=$1
shift
trip=$(mktemp -d)
cp "$bin" "$trip/kernel"
cp "$(dirname "$0")/inputs.txt" "$trip/inputs"
COPYFILE_DISABLE=1 tar -C "$trip" -czf "$trip/trial.tgz" kernel inputs
exec "$@" "systemctl is-active --quiet arq-qwen-guard && systemd-run --unit=arq-qwen-portable --wait --pipe --quiet --collect -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p NoNewPrivileges=yes -p ProtectSystem=strict -p ProtectHome=yes -p PrivateDevices=yes -p BindsTo=arq-qwen-guard.service -p After=arq-qwen-guard.service -p AllowedCPUs=4-9 -p CPUQuota=600% -p CPUWeight=5 -p MemoryMax=9G -p MemorySwapMax=0 -p RuntimeMaxSec=420 -p Nice=15 -p 'InaccessiblePaths=/var/lib/arq-chain /var/lib/arq-cat5 /var/lib/arq-public /run/arq-admission -/opt/arq-chain -/opt/arq-cat5 -/run/arq-qwen' /bin/sh -ec 'cd /tmp; tar -xzf - --no-same-owner; echo b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897 /opt/arq-qwen/model.gguf |sha256sum -c - >&2; exec ./kernel /opt/arq-qwen/model.gguf 4 < inputs'" < "$trip/trial.tgz"

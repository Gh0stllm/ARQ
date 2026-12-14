#!/bin/sh
# Separate invocations share only the private, disposable staging ledger.
set -eu
id=$1; mode=$2; bundle=$3; shift 3
case "$id" in ''|*[!a-z0-9]*) exit 2;; esac
test "${#id}" -le 14
mem=9G; runner=trial.py; portable=0
case "$mode" in
  portable-upload) check='test ! -e net';portable=1;mode=upload;;
  portable-check) check='test -d net';portable=1;runner=portable.py;mem=14G;;
  regular-check) check='test -d net && test -f restored.gguf';runner=regular/committee.py;mem=12G;;
  upload) check='test ! -e net';;
  stress|endurance|confirm) check='test -d net';;
  *) exit 2;;
esac
name=arq-qexec-$id
exec "$@" "systemctl is-active --quiet arq-qwen-guard.service && systemd-run --quiet --pipe --collect --wait --unit=$name -p StateDirectory=$name -p StateDirectoryMode=0700 -p UMask=0077 -p BindsTo=arq-qwen-guard.service -p After=arq-qwen-guard.service -p DynamicUser=yes -p PrivateNetwork=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes -p PrivateDevices=yes -p AllowedCPUs=4-9 -p CPUQuota=600% -p CPUWeight=5 -p IOWeight=5 -p MemoryMax=$mem -p MemorySwapMax=0 -p TasksMax=144 -p RuntimeMaxSec=1260 -p Nice=15 -p 'InaccessiblePaths=/var/lib/arq-chain /run/arq-admission /var/lib/arq-cat5 -/run/arq-qwen /var/lib/arq-public -/etc/letsencrypt -/opt/arq-cat5 -/opt/arq-chain -/var/lib/arq-ai-stage' -p IPAddressDeny=any -p IPAddressAllow=localhost /bin/sh -ec 'cd /var/lib/$name; $check; tar -xzf - --no-same-owner; export ARQ_PORTABLE=$portable;exec python3 -Bu $runner $mode'" < "$bundle"

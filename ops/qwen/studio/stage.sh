#!/bin/sh
set -eu
umask 077
case "$1" in gemma) id=2;;phi) id=3;;*) exit 1;;esac
name=arq-compare-test$id
test -d /var/lib/"$name"
test "$(systemctl show "$name" -p ActiveState --value)" = inactive
test ! -e /etc/systemd/system/arq-staging.service
getent group arq-studio-ipc >/dev/null || groupadd --system arq-studio-ipc
install -m644 ledger.py "/opt/arq-studio/ledger.py"
cat >/etc/systemd/system/arq-staging.service <<EOF
[Unit]
Description=ARQ $1 isolated four-seat staging ledger
Conflicts=$name.service
After=$name.service
[Service]
DynamicUser=yes
User=$name
SupplementaryGroups=arq-studio-ipc
StateDirectory=$name
StateDirectoryMode=0700
RuntimeDirectory=arq-staging
RuntimeDirectoryMode=0755
WorkingDirectory=/var/lib/$name
Environment=STUDIO_MODEL=$1
ExecStart=/usr/bin/python3 -EBc "import sys,runpy;sys.path.insert(0,'.');runpy.run_path('/opt/arq-studio/ledger.py',run_name='__main__')"
UMask=0077
CPUQuota=1600%
CPUWeight=5
IOWeight=5
Nice=15
MemoryMax=30G
MemorySwapMax=0
TasksMax=160
PrivateNetwork=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
NoNewPrivileges=yes
PrivateDevices=yes
ProtectControlGroups=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
LimitCORE=0
IPAddressDeny=any
IPAddressAllow=localhost
InaccessiblePaths=-/var/lib/arq-chain -/var/lib/arq-cat5 -/var/lib/arq-public -/var/lib/arq-standby-v1 -/var/lib/arq-instant-standby-v1
[Install]
WantedBy=multi-user.target
EOF
chmod 644 /etc/systemd/system/arq-staging.service
systemctl daemon-reload
systemctl start arq-staging
for i in $(seq 1 60);do
 if test -S /run/arq-staging/ledger.sock;then echo "$1 ready";exit 0;fi
 if ! systemctl is-active -q arq-staging;then break;fi
 sleep 1
done
journalctl -u arq-staging -n 8 --no-pager
exit 1

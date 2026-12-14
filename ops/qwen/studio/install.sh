#!/bin/sh
set -eu
umask 077
case "$1" in
 gemma) id=2; digest=04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19;;
 phi) id=3; digest=88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a;;
 *) exit 1;;
esac
python3 -c 'import ipaddress,sys; ipaddress.IPv4Address(sys.argv[1])' "$2"
src=/var/lib/arq-compare-test$id
dest=/opt/arq-studio
test ! -e "$dest"
test ! -e /etc/systemd/system/arq-studio.service
install -d -m755 "$dest"
install -m644 chat.py "$dest/"
cd "$dest"
cp --reflink=auto "$src/restored.gguf" model.gguf
cp "$src/runtime/runtime.tgz" runtime.tgz
printf '%s  model.gguf\n%s  runtime.tgz\n' "$digest" 9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b | sha256sum -c -
tar -xzf runtime.tgz --no-same-owner
cp -R "$src/runtime/deps" .
chmod -R a+rX,go-w deps llama-b13171
chmod 644 model.gguf
openssl req -new -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 730 -keyout server.key -out server.crt -subj "/CN=$1.arq.internal" -addext "subjectAltName=DNS:$1.arq.internal"
chmod 644 server.crt
cat >/etc/systemd/system/arq-studio.service <<EOF
[Unit]
Description=ARQ $1 CPU chat
After=network.target

[Service]
DynamicUser=yes
CacheDirectory=arq-studio-events
CacheDirectoryMode=0700
WorkingDirectory=$dest
ExecStart=/usr/bin/python3 -IB $dest/chat.py $1 $2
LoadCredential=server.key:$dest/server.key
Restart=always
RestartSec=5
CPUQuota=400%
CPUWeight=5
IOWeight=5
Nice=15
MemoryMax=7G
MemorySwapMax=0
TasksMax=96
LimitCORE=0
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
PrivateDevices=yes
NoNewPrivileges=yes
RestrictSUIDSGID=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
ProtectKernelModules=yes
RestrictAddressFamilies=AF_INET AF_UNIX
IPAddressDeny=any
IPAddressAllow=localhost $2/32
InaccessiblePaths=-/var/lib/arq-chain -/var/lib/arq-standby-v1 -/var/lib/arq-instant-standby-v1 -/var/lib/private
[Install]
WantedBy=multi-user.target
EOF
chmod 644 /etc/systemd/system/arq-studio.service
systemctl daemon-reload
systemctl enable --now arq-studio.service
sleep 5
systemctl is-active arq-studio
curl -sf --max-time 3 http://127.0.0.1:18465/health

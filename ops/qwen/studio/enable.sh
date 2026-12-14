#!/bin/sh
# Run after the two separate ledger and private chat checks.
set -eu
umask 077
systemctl is-active --quiet arq-staging
test -S /run/arq-staging/ledger.sock
old=$(mktemp -d)
cp -p /opt/arq-studio/chat.py "$old/chat.py"
file=/etc/systemd/system/arq-studio.service.d/ledger.conf
test ! -e "$file"
install -d -m755 /etc/systemd/system/arq-studio.service.d
printf '[Service]\nSupplementaryGroups=arq-studio-ipc\n' > "$file"
chmod 644 "$file"
install -m644 chat.py /opt/arq-studio/chat.py.new
mv /opt/arq-studio/chat.py.new /opt/arq-studio/chat.py
systemctl daemon-reload
systemctl restart arq-studio
for i in $(seq 1 20);do
 sleep 1
 if systemctl is-active -q arq-studio && curl -sf --max-time 2 http://127.0.0.1:18465/health;then
  systemctl enable arq-staging
  exit 0
 fi
done
cp -p "$old/chat.py" /opt/arq-studio/chat.py
mv "$file" "$old/ledger.conf"
systemctl daemon-reload
systemctl restart arq-studio
exit 1

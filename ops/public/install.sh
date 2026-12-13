#!/bin/sh
set -eu
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
base=/opt/arq-public
install -d -m 0755 "$base" "$base/site"
for p in publish.py admit.py rpc.py evm_rpc.py evm-location.conf proof_archive.py compact.py; do install -m 0644 "$src/$p" "$base/$p"; done
for p in index.html app.js style.css; do install -m 0644 "$src/$p" "$base/site/$p"; done
if ! id arq-rpc >/dev/null 2>&1; then useradd --system --user-group --no-create-home --shell /usr/sbin/nologin arq-rpc; fi
install -d -m 0755 /var/lib/arq-public
install -d -m 0750 -o arq-chain -g arq-rpc /var/lib/arq-public/view
for svc in publish admission rpc archive-storage; do install -m 0644 "$src/arq-$svc.service" "/etc/systemd/system/arq-$svc.service"; done
systemctl daemon-reload
systemctl enable --now arq-publish arq-admission arq-rpc arq-archive-storage
systemctl restart arq-publish arq-admission arq-rpc arq-archive-storage
install -m 0644 "$src/nginx.conf" /etc/nginx/sites-available/arq-public
ln -sfn /etc/nginx/sites-available/arq-public /etc/nginx/sites-enabled/arq-public
nginx -t
systemctl reload nginx
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
printf '%s\n' '#!/bin/sh' 'systemctl reload nginx' > /etc/letsencrypt/renewal-hooks/deploy/arq-reload
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/arq-reload

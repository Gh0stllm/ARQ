#!/bin/sh
set -eu
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
site=/opt/arq-public/site/claim
install -d -m 0755 "$site" /opt/arq-public/claim
install -m 0644 "$src"/site/* "$site/"
install -m 0644 "$src"/server.cjs "$src"/settle.cjs /opt/arq-public/claim/
install -m 0644 "$src"/nginx-location.conf /etc/nginx/arq-claim-location.conf
install -m 0644 "$src"/arq-claim.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now arq-claim
systemctl restart arq-claim
conf=/etc/nginx/sites-available/arq-public
python3 - "$conf" <<'PY'
import sys
from pathlib import Path
p=Path(sys.argv[1]); s=p.read_text(); directive='    include /etc/nginx/arq-claim-location.conf;'
if directive not in s and 'include /etc/nginx/arq-claim-location.con[f];' not in s:
    anchor='    location = /v1/transactions {'
    if s.count(anchor)!=1:raise SystemExit('Cannot identify the live ARQ server block')
    p.write_text(s.replace(anchor,directive+'\n'+anchor))
PY
nginx -t
systemctl reload nginx

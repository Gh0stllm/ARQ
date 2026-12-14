#!/bin/sh
# Run against a dedicated nginx virtual host with TLS already provisioned.
set -eu
root=/opt/arq-studio
conf=/etc/nginx/sites-available/arq-studio
test -f "$conf"
test -s gemma/index.html && test -s phi/index.html
install -d -m755 "$root"
new=$(mktemp -d "$root/release-XXXXXXXX")
cp -R gemma phi "$new/"
chmod -R a+rX,go-w "$new"
backup=$(mktemp "$root/nginx-backup-XXXXXXXX")
cp "$conf" "$backup"
install -m644 arq-studio "$conf.next"
mv -f "$conf.next" "$conf"
if ! nginx -t;then cp "$backup" "$conf";exit 1;fi
previous=$(readlink "$root/current" || true)
ln -s "$new" "$root/next"
mv -Tf "$root/next" "$root/current"
if ! systemctl reload nginx;then
    cp "$backup" "$conf"
    if test -n "$previous";then ln -s "$previous" "$root/prev"; mv -Tf "$root/prev" "$root/current";fi
    exit 1
fi
echo "Published $new"

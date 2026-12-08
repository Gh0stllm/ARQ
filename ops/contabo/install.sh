#!/bin/sh
set -eu
umask 077
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
stage=/opt/arq-stage/releases/ca58d1ad3e250ba7ba1f3e8fa6703b011835911ba49c055f59944ad30ffc6393
base=/opt/arq-chain
state=/var/lib/arq-chain
(cd "$stage" && sha256sum -c --strict SHA256SUMS >/dev/null)
if ! id arq-chain >/dev/null 2>&1; then
    useradd --system --user-group --no-create-home --home-dir "$state" --shell /usr/sbin/nologin arq-chain
fi
test "$(getent passwd arq-chain | cut -d: -f6,7)" = "$state:/usr/sbin/nologin"
install -d -m 0755 "$base" "$base/bin"
for bin in arq-node arq-local-validator arq-wallet; do
    install -m 0755 "$stage/target/release/$bin" "$base/bin/$bin"
done
for name in fleet.py genesis.py mainnet-draft.json; do install -m 0644 "$src/$name" "$base/$name"; done
if ! test -e "$state"; then
    private=$(mktemp -d /var/lib/.arq-init.XXXXXXXX)
    chown arq-chain:arq-chain "$private"
    runuser -u arq-chain -- python3 -B "$base/genesis.py" "$private/network" "$base/bin" "$base/mainnet-draft.json"
    mv -T "$private/network" "$state"
    rmdir "$private"
    sync -f /var/lib
fi
test -s "$state/genesis.json"
install -m 0644 "$src/arq-validator@.service" /etc/systemd/system/arq-validator@.service
systemctl daemon-reload
for i in 0 1 2 3; do systemctl enable --now "arq-validator@$i.service"; done
ARQ_BIN="$base/bin" runuser -u arq-chain --preserve-environment -- python3 -B "$base/fleet.py" status

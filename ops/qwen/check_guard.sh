#!/bin/bash
# End a dedicated staging monitor while its bound replicas are busy.
# Never controls any validator unit.
set -euo pipefail
cd "$(dirname "$0")"
run=trip${1:?unique suffix}
[[ $run =~ ^trip[a-z0-9]{1,12}$ ]]
name=arq-qwen-$run
bash run.sh "$run" 2 200
for _ in {1..80}; do
    systemctl is-active --quiet "$name"
    if journalctl -u "$name" -o cat --no-pager | grep -q '"event": "ready"'; then
        sleep 1
        systemctl is-active --quiet "$name"
        systemctl kill --signal=SIGTERM "$name-guard.service"
        for _ in {1..60}; do
            if ! systemctl is-active --quiet "$name"; then
                [[ "$(systemctl show "$name" -p MainPID --value)" = 0 ]] || { sleep .1; continue; }
                [[ ! -e /var/lib/$name/0.cert ]]
                echo "Monitor exited during inference. Bound AI unit stopped before certification."
                exit 0
            fi
            sleep .1
        done
        break
    fi
    sleep .25
done
systemctl stop "$name.service" "$name-guard.service"
exit 1

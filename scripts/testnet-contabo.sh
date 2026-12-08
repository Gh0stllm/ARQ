#!/bin/sh
# Run the installed staging release as a bounded, local-only systemd job.
set -eu
release_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
run_id=$(date -u +%Y%m%dT%H%M%S%NZ)
state_dir=/var/lib/arq-stage/runs/$run_id
printf 'ARQ staging state: %s\n' "$state_dir"
exec systemd-run --wait --pipe --collect --unit="arq-stage-$run_id" \
    --uid=arq-stage --gid=arq-stage \
    --property=CPUQuota=200% --property=MemoryMax=2G --property=TasksMax=64 \
    --property=UMask=0077 --property=PrivateNetwork=yes \
    --property=RestrictAddressFamilies=AF_UNIX --property=PrivateTmp=yes \
    --property=NoNewPrivileges=yes --property=ProtectSystem=strict \
    --property=ProtectHome=yes --property=ReadWritePaths=/var/lib/arq-stage/runs \
    /usr/bin/python3 "$release_dir/scripts/four-validators.py" --state-dir "$state_dir"

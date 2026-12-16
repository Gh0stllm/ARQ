#!/bin/bash
# Run from tools/hypercompression with L set to the existing local AHP2-local tree.
set -euo pipefail
: "${L:?Set L to the absolute local AHP2-local directory}"
export O="$L/v8" CARGO_TARGET_DIR="$PWD/recursion/target" CARGO_NET_OFFLINE=true
bin="$CARGO_TARGET_DIR/release"
test -x "$bin/ahp-five"
test -x "$O/bitcoin-29.0/bin/bitcoind"
test -x "$O/bitcoin-29.0/bin/bitcoin-cli"
cargo build --release --offline --locked --manifest-path v8/Cargo.toml
if [[ ! -d "$O/archives" ]]; then
  (cd "$L/v7/kit" && python3 -EBs restore.py full data "$O/archives") >"$O/restore.log" 2>&1
fi
cp "$L/category-public.bin" "$O/"
"$bin/ahp-five" native "$O" "$L/v5" >"$O/native.log" 2>&1
"$bin/helix-audit" "$O/archives" >"$O/legacy.log"
"$bin/helix-audit" forks >"$O/forks.log"
python3 -B v8/scenarios.py | tee "$O/run.log"
python3 -B v8/check.py "$O/results.json"
python3 -B v8/cadence.py >"$O/cadence.json"

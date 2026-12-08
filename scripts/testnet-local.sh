#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo build --locked --release --workspace
cargo build --locked --release --target wasm32-unknown-unknown -p arq-counter
exec python3 scripts/four-validators.py "$@"

#!/bin/bash
set -eu
cd "$(dirname "$0")"
base="${D:?set scratch directory}/native"
mkdir -p "$base"
cp -R native/{Cargo.lock,Cargo.toml,src} "$base/"
cp guest/src/{ml,slh,audit}.rs "$base/src/"
python3 tables.py "$1" "$base/src"
cargo build --release --locked --offline --manifest-path "$base/Cargo.toml"

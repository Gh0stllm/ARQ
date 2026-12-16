#!/bin/bash
set -eu
cd "$(dirname "$0")"
base="${D:?set D to a scratch directory}/build"
mkdir -p "$base"
cp -R Cargo.lock Cargo.toml build.rs guest src ../v11/permutation "$base/"
cp src/layout.rs "$base/guest/src/layout.rs"
cp ../v11/guest/src/{audit,ml,slh}.rs "$base/guest/src/"
python3 ../v11/tables.py "$1" "$base/guest/src"
printf '\n[package.metadata.risc0]\nrustc-flags = ["--remap-path-prefix=%s=/builder"]\n' "$HOME" >> "$base/guest/Cargo.toml"
cargo build --offline --release --locked --manifest-path "$base/Cargo.toml"

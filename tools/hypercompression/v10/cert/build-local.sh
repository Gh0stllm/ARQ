#!/bin/bash
set -eu
base="$D/cert"
mkdir -p "$base"
cp -R v10/cert/{Cargo.lock,Cargo.toml,build.rs,guest,src,permutation} "$base/"
cp v10/src/lib.rs "$base/guest/src/audit.rs"
printf '\n[package.metadata.risc0]\nrustc-flags = ["--remap-path-prefix=%s=/builder"]\n' "$HOME" >> "$base/guest/Cargo.toml"
cargo build --offline --release --locked --manifest-path "$base/Cargo.toml"

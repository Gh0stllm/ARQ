#!/bin/bash
set -eu
base="$D/clean"
mkdir -p "$base"
cp -R v10/zk/{Cargo.lock,Cargo.toml,build.rs,guest,src} "$base/"
printf '\n[package.metadata.risc0]\nrustc-flags = ["--remap-path-prefix=%s=/builder"]\n' "$HOME" >> "$base/guest/Cargo.toml"
cargo build --offline --release --locked --manifest-path "$base/Cargo.toml"

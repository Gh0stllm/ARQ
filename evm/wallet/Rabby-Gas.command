#!/bin/zsh
# One request only. The Swift helper never approves a transaction.
set -eu
cd "${0:A:h}"
command -v node >/dev/null || { echo "Install Node.js first."; exit 1; }
echo "Waiting for a verified ARQ return in Rabby. Leave the review window open."
exec /usr/bin/swift rabby-gas.swift "$PWD/check-return.mjs"

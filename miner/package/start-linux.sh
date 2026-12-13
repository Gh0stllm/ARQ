#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)'; then
 echo "Please install Node.js 22 or newer from https://nodejs.org or open ARQ Miner.html without installing anything."
 exit 1
fi
exec node arq-miner.mjs

#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
out=${1:?supply output directory}
mkdir -p "$out"
ops/rabby/node_modules/.bin/esbuild sites/sealed/private.js --bundle --platform=browser --target=es2022 --format=esm --minify --outfile="$out/private.js"
cat evm/node_modules/@noble/{post-quantum,hashes,ciphers}/LICENSE > "$out/private-licenses.txt"
cp sites/sealed/private.html sites/sealed/private.css "$out/"
ops/rabby/node_modules/.bin/esbuild sites/qwen/mainnet.js --bundle --platform=browser --target=es2022 --format=esm --minify --outfile="$out/mainnet.bundle.js"

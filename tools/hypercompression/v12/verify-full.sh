#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
scratch=$(mktemp -d)
trap 'rm -f "$scratch/full.stark"; rmdir "$scratch"' EXIT
cat receipts/full.parta{a,b,c,d,e,f,g} > "$scratch/full.stark"
python3 - "$scratch/full.stark" <<'PY'
import hashlib,sys,pathlib
b=pathlib.Path(sys.argv[1]).read_bytes()
if len(b)!=1634563 or hashlib.sha256(b).hexdigest()!='7b7040f7d46ffc4caff8f4043b228227e37d2dd285bc4bee6203e492937df865':
    raise ValueError('wrong proof bytes')
PY
cargo build --release --locked
export HELIX_LARGE_MEMORY=1
"${CARGO_TARGET_DIR:-target}/release/helix-twelve" negative "$scratch/full.stark" receipts full

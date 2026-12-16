#!/usr/bin/env bash
# Run from a fresh disposable copy of v12. Supply only public inputs.
set -euo pipefail
export HELIX_LARGE_MEMORY=1 RAYON_NUM_THREADS=${RAYON_NUM_THREADS:-16}
cargo test --release --locked
cargo build --release --locked
bin=target/release/helix-twelve
"$bin" check - receipts full
"$bin" export witness.bin receipts full
echo '1cddab8e5b8f30561f2f54f56f368d178212b784c1c2d14411e472f22b50c132  witness.bin'|sha256sum -c -
if nvcc -O3 -arch=native -std=c++17 chains.cu -o chains; then
  ./chains <witness.bin || echo GPU_CHECK_FAILED
else
  echo GPU_COMPILE_FAILED
fi
time "$bin" prove full.stark receipts full
time "$bin" verify full.stark receipts full
sha256sum full.stark
echo FULL_OK
"$bin" negative full.stark receipts full
echo NEGATIVE_OK

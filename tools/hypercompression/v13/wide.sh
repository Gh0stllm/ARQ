#!/usr/bin/env bash
# Run after the baseline, on the same disposable B300 machine.
set -euo pipefail
: "${STOP_BEFORE:?set budget deadline}"
export RISC0_PROVER=local CUDA_HOME=/usr/local/cuda NVCC_APPEND_FLAGS="-arch=native"
export LIBCLANG_PATH=/usr/lib/llvm-18/lib PROTOC=/usr/local/lib/python3.12/dist-packages/torch/bin/protoc
export BINDGEN_EXTRA_CLANG_ARGS="-isystem /usr/lib/llvm-18/lib/clang/18/include -isystem /usr/include/x86_64-linux-gnu"
mkdir wide
cp -R cuda/{src,Cargo.toml,Cargo.lock} wide/
sed -i 's/segment_limit_po2(20)/segment_limit_po2(22).keccak_max_po2(18).unwrap()/' wide/src/main.rs
grep 'segment_limit_po2(22)' wide/src/main.rs
cmp cuda/src/guest.elf wide/src/guest.elf
cp cuda/target/release/helix-genesis baseline
CARGO_TARGET_DIR="$PWD/cuda/target" cargo build --locked --offline --release --manifest-path wide/Cargo.toml
mkdir results/wide
for f in index.bin checked.rows 100000.commit;do ln -s "$PWD/input/$f" results/wide/;done
nvidia-smi --query-gpu=timestamp,utilization.gpu,memory.used --format=csv,noheader,nounits -l 1 >>gpu.csv &
mon=$!
trap 'kill "$mon" || true' EXIT
left=$((STOP_BEFORE-$(date +%s)))
test "$left" -gt 60
time timeout "$left" cuda/target/release/helix-genesis prove results/wide 100000
time ./baseline verify results/wide 100000
sha256sum results/wide/v13-100000-100000.stark
echo WIDE_COMPLETE

# Optional second leaf and recursive join. Use only if the deadline permits.
if [[ ${WIDE_PAIR:-0} == 1 ]]; then
  ln -s "$PWD/input/99999.commit" results/wide/
  for last in 99999 100000; do
    left=$((STOP_BEFORE-$(date +%s)))
    test "$left" -gt 20
    time timeout "$left" cuda/target/release/helix-genesis prove results/wide 99999 "$last"
    time ./baseline verify results/wide 99999 "$last"
    sha256sum "results/wide/v13-99999-$last.stark"
  done
fi

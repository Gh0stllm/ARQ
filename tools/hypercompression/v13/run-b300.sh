#!/usr/bin/env bash
# Fresh isolated machine only. The existing archive is read-only input.
set -euo pipefail
: "${STOP_BEFORE:?Unix timestamp before the cloud shutdown deadline}"
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv
nvcc --version
# Some CUDA images ship protoc inside torch but omit it from PATH.
if [[ -z ${PROTOC:-} ]]; then
  PROTOC="$(command -v protoc || true)"
  if [[ -z "$PROTOC" ]]; then
    for tool in /usr/local/lib/python*/dist-packages/torch/bin/protoc; do
      if [[ -x "$tool" ]]; then PROTOC="$tool"; break; fi
    done
  fi
fi
export PROTOC
"${PROTOC:?install protobuf-compiler before building}" --version
if [[ -z ${LIBCLANG_PATH:-} ]]; then
  clang_so=$(find /usr/lib /usr/local/lib -name libclang.so -print -quit)
  if [[ -z "$clang_so" ]]; then
    echo 'Install libclang-dev before compiling the CUDA prover' >&2
    exit 1
  fi
  export LIBCLANG_PATH="${clang_so%/*}"
fi
unset RISC0_DEV_MODE
export CUDA_HOME=/usr/local/cuda RISC0_PROVER=local CARGO_BUILD_JOBS=16
export NVCC_APPEND_FLAGS="-arch=native"
echo '8e4d064a4817ea2f567b0d3573140e105ddee6bdc9ef3ae67afcb6af4ce3002b  cuda/src/guest.elf'|sha256sum -c -
cp /workspace/helix9/index.bin input/
sha256sum -c <<'HASHES'
a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e  input/index.bin
a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4  input/checked.rows
9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31  input/transition.bin
HASHES
python3 -B extract.py /workspace/helix9 input
cargo fetch --manifest-path cuda/Cargo.toml --locked --target x86_64-unknown-linux-gnu -q
cp cuda/Cargo.lock original.lock
python3 -B split_cuda.py "$HOME"/.cargo/registry/src/*/risc0-circuit-keccak-sys-4.2.0 keccak
printf '\n[patch.crates-io]\nrisc0-circuit-keccak-sys = { path = "../keccak" }\n' >> cuda/Cargo.toml
build(){
 cargo build --offline --release --manifest-path cuda/Cargo.toml >build.log 2>&1 &
 local worker=$!
 while kill -0 "$worker" 2>/dev/null; do
   tail -1 build.log
   sleep 10
 done
 wait "$worker"
}
if ! build; then
 tail -20 build.log|cut -c1-250
 echo 'Retrying unmodified CUDA compilation'
 sed -i '/^\[patch.crates-io\]/,$d' cuda/Cargo.toml
 cp original.lock cuda/Cargo.lock
 export CARGO_BUILD_JOBS=8
 build || { tail -20 build.log|cut -c1-250;exit 1; }
fi
bin=cuda/target/release/helix-genesis
"$bin" plan input 1 100000
nvidia-smi --query-gpu=timestamp,utilization.gpu,memory.used --format=csv,noheader,nounits -l 1 > gpu.csv &
mon=$!
trap 'kill "$mon" || true' EXIT
python3 -u -B benchmark.py "$bin" input results --stop-before "$STOP_BEFORE"
echo V13_COMPLETE

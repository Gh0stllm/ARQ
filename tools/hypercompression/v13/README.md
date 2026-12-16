# Helix v13 • GPU proving and recursive batch experiment

**[Final B300 comparison](COMPARISON.md)** · [Baseline measurements and receipts](B300.md) · Recursive proving and independent sample verification passed. The full 100,000-block receipt, 1,000× end-to-end speedup and Category 5 proof soundness remain open.

## Construction

This branch uses the RISC Zero 3.2 CUDA prover path from v11, replacing v12’s standalone Plonky3 component benchmark for these experiments. The CUDA feature selects the RV32IM, Keccak, recursion and ZKP backends. Guest execution, scheduling, some witness preparation, input handling and independent verification still require the host. This is not a port of the v12 AIR or an entirely device-resident prover. Pinned v13 receipts cannot substitute v11 or v12 receipts.

Each direct guest invocation verifies one through eight contiguous historical certificates. It hashes actual archived bytes, checks voter keys, signatures, vote thresholds, block bindings and history links, and verifies all 16 endorsements at the handover. The guest uses the sibling v11 implementation for ML-DSA-65, ML-DSA-87 and SLH-DSA-SHAKE-256s. Blocks 1–3 retain legacy-only authentication. Blocks 4–100,000 require paired signatures. These checks do not give the recursive proof system a Category 5 security rating. State execution is outside this claim.

The batch tree uses the same midpoint split and v13 digest domains as recursive verification. A join checks two verified child receipts, the same image, adjacent heights, canonical split and matching chain endpoints. Counts use checked arithmetic. The final verifier checks a pinned 36-word journal and compiled image. It rejects development receipts and trailing bytes. The expected journal is a target for verification, and cannot establish that any receipt exists.

The full schedule has 14,688 batches of six and 1,696 batches of seven, with 16,383 joins. This reduces join count 83.6% relative to 99,999. Total work still includes all 491,694 legacy precommits and 486,394 paired votes. This schedule has been checked for coverage only. The benchmark runs selected ranges.

## Local results

[Guest execution measurements](execution.json) record cycles before proving. Blocks 99,999 and 100,000 required 128,565,324 cycles separately and 128,562,279 together. The paired batch saves 3,045 cycles before accounting for a separate join. Unit tests cover odd and even partitions, endpoint mismatches, duplicate and reversed ranges and invalid batch lengths. Further local checks rejected a previous guest image, a previous partial receipt submitted as a root, an oversized batch, a zero start height and a missing proof.

## Offline reproduction

Use the v11 pinned offline archive and transition, audited rows and Rust/RISC Zero environment. The build script copies only required sources into scratch. Pre-cache the locked dependencies. Use a clean target directory and scratch outside the source tree. The guest image starts with decimal word 3011244620. The complete image ID is pinned in prover.py and src/main.rs.

```sh
export D=/path/to/fresh-scratch
export CARGO_TARGET_DIR="$D/target"
export RISC0_BUILD_LOCKED=1
bash build.sh "$ARCHIVE/transition.bin"
cargo test --locked --release --manifest-path "$D/build/Cargo.toml"
"$CARGO_TARGET_DIR/release/helix-genesis" plan "$ARCHIVE" 1 100000
python3 prover.py "$CARGO_TARGET_DIR" "$D/cuda" cuda
```

On the GPU machine build the exported CUDA package with the CUDA toolchain, check the device and monitor GPU usage. Use one empty output directory per benchmark. Input must include index.bin, checked.rows, transition.bin and the eight height.commit files for heights 1–4, 79,124–79,125 and 99,999–100,000. Use a real Unix timestamp for STOP_BEFORE. It limits benchmark subprocesses only. Enforce a separate cloud shutdown deadline.

```sh
cargo build --release --manifest-path "$D/cuda/Cargo.toml"
python3 benchmark.py "$CARGO_TARGET_DIR/release/helix-genesis" "$ARCHIVE" "$D/results" --stop-before "$STOP_BEFORE"
```

The runner tests a two-level recursive tree, a direct four-block batch, two paired-signature leaves with their recursive join, the equivalent direct two-block batch and the validator handover. It checks each receipt in a fresh process, records sizes, cycle counts and elapsed times and refuses to overwrite outputs. Check the receipts again using the independent local verifier. Only the following verification against the trusted build qualifies as historical certificate coverage for all 100,000 heights. Require the single serialized artifact to be below 5,000,000 bytes.

```sh
"$CARGO_TARGET_DIR/release/helix-genesis" verify-root "$ROOT_RECEIPT"
```

## Verify exported samples without access to the archive

The lightweight checker uses public journals derived independently from the historical index and audit rows. It requires the client dependencies, with development mode disabled. It needs neither CUDA nor an ARQ node. If both a direct and recursive receipt exist for a range, both must match exactly the same statement. Supply an optional label to check just one.

```sh
cargo run --release --locked --manifest-path check/Cargo.toml -- receipts 1 2 early
```

To regenerate the statements with the offline archive run `python3 -B manifest.py "$ARCHIVE" check/src/samples.rs`. Its full-range journal must match expected.json. This file is a verification target, not a receipt. To check a partial export independently, run `python3 -B verify_run.py CLIENT ARCHIVE RECEIPTS` where CLIENT is the trusted v13 host binary from build.sh. The check requires the named job order and rejects bit flips, trailing bytes and partial receipts presented as the complete history.

## B300 comparison runs

Use the same v13 ELF and verified offline inputs throughout. The baseline runner expects the v11 extract.py beside benchmark.py, the exported cuda directory and the checked.rows and transition.bin files under input. The machine must already have the Rust toolchain, CUDA development headers, protoc and libclang with Clang's system headers. During this run I supplied the bundled torch protoc, installed libclang-dev and set the Clang include paths explicitly after initial build failures. The compilation time is excluded from per-proof figures and included in pod cost.

For concurrent leaves use `python3 parallel.py cuda/target/release/helix-genesis input results/parallel "$STOP_BEFORE"` after the baseline. For the larger work units run `WIDE_PAIR=1 bash wide.sh` last in the disposable build directory. It saves the original verifier as baseline. Its new host uses 2²² instead of 2²⁰ as the segment cycle limit and raises the Keccak limit from 2¹⁷ to 2¹⁸. Compare the pair runs as a whole. Timings include both leaves and the merge, and the parallel run overlaps leaf times.

The portable verifier uses the same paired-vote public statements for both experiments. For example, run `cargo run --release --locked --manifest-path check/Cargo.toml -- receipts 99999 100000 parallel`. The baseline's verify_run.py only reads the ordered jobs.jsonl. Each extra receipt uses the same pinned image and expected statement as the corresponding baseline range.

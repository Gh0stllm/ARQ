# Helix v12 · Dedicated signature circuit research

**[B300 results and proof](B300.md)** · Height 100,000, all 64 WOTS+ layers, 1,634,563 proof bytes. Run `bash verify-full.sh` to check the published proof.

This experiment targets the WOTS+ chains inside ARQ’s SLH-DSA-SHAKE-256s verifier. It uses a dedicated Plonky3 Keccak AIR with a verifier-generated fixed schedule, independent of the v11 RISC Zero receipts. This is a component proof. It cannot attest to a complete block, the historical archive or Category 5 proof security.

The first public fixture comes from height 100,000, first paired vote, layer zero. capture.py runs a disposable instrumented copy of the v11 native verifier against the pinned historical commit and handover. It exports eight layers per vote, 4,385 bytes each. The fixture contains the seat, public seed, address, input node, 67 signature elements and corresponding endpoints. None of the private signing material is required.

The verifier derives all 64 digits, three checksum digits and the complete sequence of big-endian addresses. It checks zero-step chains directly. For every active permutation it fixes the 200-byte state outside the carried node, including SHAKE padding and zero capacity. It enforces the starting node, the first 32 output bytes at every link and the last output against the expected endpoint. The schedule is committed as preprocessed columns. Padded rows do not count as chain steps.

This uses the Plonky3 benchmark configuration with SHA-256, BabyBear and a degree-four extension. It is not a production security profile. No Category 5-equivalent STARK soundness is claimed. These proofs cannot be substituted for v11 certificates.

## Block 100,000 • offline measurements

Eight paired votes from seats 0–3 and 8–11. Four Rayon workers, Apple silicon CPU, one process per vote, sequential. Each vote used 131,072 rows. [Measurements by vote](results.json).

| Scope | Permutations | Setup | Proving | Verification after setup | Proof bytes |
|---|---:|---:|---:|---:|---:|
| [WOTS+ only](https://github.com/Gh0stllm/ARQ/commit/5ee64fa8851cee2f26d0e6c1ed1d182d7bd6e15b) | 31,590 | 483 ms | 14.874 s | 46.01 ms | 11,920,856 |
| WOTS+ and paths | 34,742 | 430 ms | 14.134 s | 45.73 ms | 11,943,576 |

The second pass adds 22 FORS leaves, 308 FORS internal hashes and 64 XMSS path hashes per vote. Fixed schedule columns select the left or right carried child and constrain the sibling. The additional work fits existing padding. Each run is a single observation. The timing difference could be noise. Proving includes trace construction. Timings exclude parsing, native path reconstruction, process startup and serialization. Verification also needs setup. The eight external statements add 377,688 bytes. Rebuilding the schedule requires native H_msg, FORS and XMSS replay, WOTS endpoint compression and root comparison. These public statements are pinned to the sample by SHA-256. The implementation is a research tool for trusted local inputs.

### Acceptance gates

* Rechecked all 100,000 index entries with v10/ranges.py and the saved audit digest against [v11](../v11/BENCHMARK.md). These checks reuse the previous audit. Only height 100,000 supplied the signatures for these circuits.
* A full proof still needs ML-DSA-65 and ML-DSA-87 verification, roster and quorum checks, message and history binding, recursive verification of the resulting proofs and an independently reviewed security profile. Heights 1–3 are legacy-only. Category 5 signatures start at height 4. No historical security upgrade is implied.
* The 5,000,000-byte serialized root remains outstanding. Even the eight unmerged path proofs exceed it. The v11 H100 result of 187.919 s covers a complete certificate. A matched 1,000× result would need at most 187.919 ms on that hardware with equivalent coverage. This CPU component run cannot establish that speedup. No zkVM guest cycle count applies to this AIR.

### Reproduce

Use Cargo with the checked-in lockfile. The sample proof is split for transport. Concatenate in lexical order. Its SHA-256 must be 5d8a705f859654339ab9f2387a9c6c528cb7a4a06e1ca55d8ee6d730b9cbed2e.

```sh
export RAYON_NUM_THREADS=4
cargo test --release --locked
cargo build --release --locked
bin=target/release/helix-twelve
out=$(mktemp -d)
cat receipts/path0.parta? > "$out/sample.stark"
"$bin" negative "$out/sample.stark" receipts/statement-0.bin
for i in 0 1 2 3 4 5 6 7; do
  cp "receipts/statement-$i.bin" "$out/"
  "$bin" prove "$out/path$i.stark" "$out/statement-$i.bin"
  "$bin" verify "$out/path$i.stark" "$out/statement-$i.bin"
done
```

For the original eight files, run `python3 check.py "$bin" "$out"` to enforce the recorded digests, verify in fresh processes and test cross-vote substitution, trailing bytes, a bit flip and truncation. Fresh proofs may differ in proof-of-work nonces. The negative command checks the seed, address, input, padding, capacity, endpoint, continuation and sibling direction. The unit test checks zero-step equality.

To rebuild the statements from offline data, pass the same two absolute directories to capture.py and then fixture.py. The first is fresh scratch space, the second contains the pinned 100000.commit and transition.bin. Cache the v11 native dependencies first. No network or signing keys are needed at runtime.

## Fused eight-vote architecture

One transcript, trace and FRI proof span all eight signers. The loader requires the pinned eight statements in order, a common 202-byte message prefix at height 100,000 and a unique signer mask of 0xF0F. Every vote begins with a fixed input and ends with a checked endpoint. This fuses work before proving and does not recursively verify existing proofs.

| Mode | Scope per signer | Total permutations | Trace rows | Status |
|---|---|---:|---:|---|
| pilot | First WOTS+ layer and its XMSS path | 4,024 | 131,072 | 1,489,567 bytes, verified |
| full | 22 FORS trees, all eight WOTS+ layers and XMSS paths | 34,742 | 1,048,576 | 1,634,563 bytes, verified on Linux and macOS |

The pilot used 60.14 ms for setup, 1.686 s for proving and 5.30 ms for verification after setup. Verification in another process passed. Missing, duplicated, reordered and altered fixtures failed. The pilot omits the other layers and computes FORS natively. Its timing and size cannot be compared as equivalent coverage to the eight full component proofs above. Neither mode includes ML-DSA in the AIR. The full trace occupies 11,043,602,432 bytes before expansion. With the 2× expanded copy that is over 33 GB before additional buffers. Proof construction for this size requires an explicit large-memory opt-in. The [B300 run](B300.md) completed with the large-memory option enabled.

```sh
bin=target/release/helix-twelve
out=$(mktemp -d)
cat receipts/fused.parta? > "$out/fused.stark"
"$bin" negative "$out/fused.stark" receipts pilot
"$bin" check - receipts full
"$bin" prove "$out/new.stark" receipts pilot
```

Pilot SHA-256 is d9b5c4c80ccb955e0536a903a9575fe5f3d389314cedf8fbff6e4271a5f93023. With sufficient dedicated memory, set HELIX_LARGE_MEMORY=1 and use full in place of pilot for both proving and verification. This remains a research-only component benchmark.

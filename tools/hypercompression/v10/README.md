# Helix v10 · Historical certificate verification

The first three blocks have legacy precommits only. Category 5 block signatures began at height 4. A strict policy requiring both Category 5 signatures at every height from 1 through 100,000 must reject this record.

| Heights | Required evidence |
|---|---|
| 1–3 | Legacy ML-DSA-65 precommits, 3 of 4 minimum, pinned state roots |
| 4–79,124 | Legacy precommits and paired ML-DSA-87 plus SLH-DSA-SHAKE-256s votes, 3 of 4 minimum for each certificate |
| 79,125–100,000 | Both certificates, 8 of 12 minimum for each |

The transition verifier pins both rosters and the height 79,124 state root. It checks all four release and twelve acceptance signatures under all three algorithms. A startup check verifies the historical transition even when the selected sample excludes it.

The native audit checks all submitted signatures, distinct seats, the block body hash, signed parent and result roots, chain, epoch, height and round. It requires the original v9 index and ordered archive SHA-256. It reports counts by era. The sample command checks individual certificates only. Neither command executes ledger transactions or checks round-change safety, bridge authorization or data availability. A successful native check is not a succinct proof. The v9 receipt covers only its index.

## Reproduce offline

Use the original public handover file (SHA-256 `9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31`). The tests also expect historical commits 79124 and 79125 under `../evidence`. No mainnet access is needed.

```sh
cargo build --release --locked
HELIX_TRANSITION="$PWD/transition.bin" cargo test --release --locked
target/release/helix-ten transition.bin sample 79124:../evidence/79124.commit 79125:../evidence/79125.commit
target/release/helix-ten transition.bin audit /path/to/helix9 checked.rows
```

The audit input uses the [v9 batch layout](../HELIX.md) with files named by first height, plus index.bin. The binary output is generated only after every batch passes. Each 72-byte row contains the little-endian height, parent and result roots and two little-endian seat masks. Keep the entire source archive available for independent replay.

## Ten equal ranges

The [range plan](ranges.json) partitions the existing v9 index into ten consecutive intervals of exactly 10,000 blocks. Regenerate it with `python3 ranges.py /path/to/helix9/index.bin`. The first range covers three legacy-only blocks. Range eight contains the handover. The [measured results](#guest-cycles) below distinguish range summaries from individual certificate checks.

## Completed native audit

On a single isolated Runpod host the CPU audit finished in 234.74 seconds with 17 Rayon workers. The input comprised 25,672,510,034 bytes of ordered binary commits. The archive SHA-256 was `63cccbf541c0f19615dbe169fa4cf7a904ef3b22669ab08e91c0fd2aa724549a`. The 7,200,000-byte checked.rows digest was `a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4`.

| Heights | Precommits | Paired votes |
|---|---:|---:|
|1–3|12|0|
|4–79,124|316,484|316,484|
|79,125–100,000|175,198|169,910|
|Total|491,694|486,394|

The audit also verified each of 16 transition endorsements under all three algorithms. Historical certificate policy passed. Uniform Category 5 from genesis failed.

## Two different proof statements

* The zk guest checks 10,000 consecutive heights, length bounds, state-root continuity and quorum counts from seat masks. It commits to both the index and audit rows for that interval. It does **not** derive those rows from block bodies or authenticate signatures. The independent check program pins every expected journal to the native audit, including interval endpoints. Regenerate these constants with `python3 journals.py /path/to/audit-directory` and compare against check/src/expected.rs. The directory must contain checked.rows and index.bin.
* The cert guest authenticates one complete historical block certificate against a pinned public roster. Its journal contains height, length, block SHA-256, parent, result and masks. It relies on the separate handover audit. Executing this guest for block 100,000 took 186,924,335 cycles. Execution alone supplies no proof.

The RISC Zero proof system has its own security parameters. Do not infer Category 5 proof security from the algorithms verified by the guest. Neither statement authorizes spending, replaces the archive or proves ledger execution.

To build the guests, from tools/hypercompression export D pointing to an empty scratch directory. Use a RISC Zero Rust toolchain with the locked dependencies cached, run `bash v10/zk/build-local.sh` or `bash v10/cert/build-local.sh` and use the respective helix-genesis executable from that scratch build. Each accepts execute, prove or verify, followed by the audit directory. The certificate mode takes a final height and needs transition.bin and HEIGHT.commit. Proving requires a local prover build with the CUDA feature. Verify the image ID before trusting a rebuild.

## Verify the ten range receipts

Run from this directory with Cargo and a standard Rust toolchain. No GPU, chain connection or private data is needed for the pinned verifier.

```sh
cargo run --release --locked --manifest-path check/Cargo.toml -- receipts
python3 negative.py check/target/release/helix-genesis receipts
```

Each range produced a 223,538-byte succinct RISC Zero receipt. The H100 SXM took 116.42 seconds across the ten prove-and-verify calls with a sampled peak of 14,925 MiB device memory. The independent pinned verifier and the audit-file verifier both accepted all ten on a second machine. [Ten negative cases](tests.json) failed as expected. The total of 2,235,380 bytes is below the 5,000,000-byte budget **for linked audit summaries only**. The verifier, journal constants, audit rows, raw archive and any separate certificate benchmark are excluded from the receipt size. This is neither lossless archival compression nor a full consensus proof.

## Guest cycles

A guest cycle measures work inside the RISC Zero virtual machine. It does not measure GPU clock cycles, electricity or wall time. Both tables use the executor’s cycles() counter with segment limit 2²⁰. These figures exclude prover recursion, input preparation and native signature checks. The two guests compute different statements.

| Range | Heights | Guest cycles | H100 prove and verify (s) | Paired votes checked by CPU |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1–10,000 | 4,333,191 | 15.241 | 39,988 |
| 2 | 10,001–20,000 | 4,333,230 | 11.495 | 40,000 |
| 3 | 20,001–30,000 | 4,333,230 | 11.346 | 40,000 |
| 4 | 30,001–40,000 | 4,333,230 | 11.364 | 40,000 |
| 5 | 40,001–50,000 | 4,333,230 | 11.185 | 40,000 |
| 6 | 50,001–60,000 | 4,333,230 | 11.297 | 40,000 |
| 7 | 60,001–70,000 | 4,333,230 | 11.212 | 40,000 |
| 8 | 70,001–80,000 | 4,334,106 | 11.003 | 43,627 |
| 9 | 80,001–90,000 | 4,343,230 | 10.961 | 81,729 |
| 10 | 90,001–100,000 | 4,343,230 | 11.318 | 81,050 |
| **Total** | **1–100,000** | **43,353,137** | **116.421** | **486,394** |

The times exclude setup, compilation and the initial CPU audit. The range receipts are independent. Within each receipt the prover folds execution segments. Cross-range continuity comes from the pinned journals, derived by checking every boundary in journals.py. There is no final recursive merge of these ten receipts.

### Individual block certificate guest

Each execution verifies the supplied legacy precommits and every paired signature in that block. The pinned roster is a trusted input. These are independent executions and are separate from the ten summaries above.

| Block | Legacy | Paired | Guest cycles |
| ---: | ---: | ---: | ---: |
| 1 | 4 | 0 | 21,063,883 |
| 2 | 4 | 0 | 21,037,896 |
| 3 | 4 | 0 | 21,037,741 |
| 4 | 4 | 4 | 103,598,320 |
| 100 | 4 | 4 | 103,686,139 |
| 79,124 | 4 | 4 | 103,466,550 |
| 79,125 | 8 | 8 | 190,550,761 |
| 100,000 | 8 | 8 | 186,924,335 |
| **Eight samples** | **40** | **28** | **751,365,625** |

[Machine-readable counters](cycles.json) include the two image IDs. Reproduce them with the respective execute commands. The full native audit ran outside the VM and has no guest cycle count. No full-history certificate cycle count was measured.

### Block 100,000 signature proof

The [additional certificate receipt](receipts/cert-100000.stark) verifies eight ML-DSA-65 precommits and eight ML-DSA-87 plus SLH-DSA-SHAKE-256s pairs for block 100,000. The guest used **186,924,335 user cycles**. Proving and checking on one H100 SXM took **516.338 seconds** and peaked at 27,155 MiB of sampled device memory. The 223,442-byte receipt passed both local verifiers. Its journal pins the last commit SHA-256, masks and state roots. The ten range receipts plus this separate benchmark total 2,458,822 bytes. Only this single certificate was proven in the VM.

```sh
cargo run --release --locked --manifest-path check/Cargo.toml -- receipts --certificate
```

The executor counter excludes continuation overhead and power-of-two padding. The 43,353,137 range cycles and 751,365,625 sampled certificate cycles are separate workloads. The block 100,000 count is already part of the sample total. Check [SHA-256 values](checksums.json) for all eleven receipts.

### Planning estimate only

Weighting the three legacy executions by their actual counts, the mean of blocks 4, 100 and 79,124 by 79,121, and the mean of blocks 79,125 and 100,000 by 20,876 gives approximately 12.14 trillion certificate guest cycles. Applying the measured block 100,000 seconds per cycle to that estimate gives roughly 9,300 single-H100 hours, or $41,000 at $4.404 per hour. This is a rough scenario, not a quote or a completed run. The small sample underrepresents larger payloads and variable vote counts. Keccak acceleration, segment padding, batching and proof aggregation can materially change the cost. No full-history proving job was started.

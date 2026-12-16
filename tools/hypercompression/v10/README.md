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

The [range plan](ranges.json) partitions the existing v9 index into ten consecutive intervals of exactly 10,000 blocks. Regenerate it with `python3 ranges.py /path/to/helix9/index.bin`. The first range covers three legacy-only blocks. Range eight contains the handover. The plan provides expected inputs, not ten completed proofs.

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

| Range | Prove and verify (s) | Paired votes checked by CPU |
| ---: | ---: | ---: |
| 1 | 15.241 | 39,988 |
| 2 | 11.495 | 40,000 |
| 3 | 11.346 | 40,000 |
| 4 | 11.364 | 40,000 |
| 5 | 11.185 | 40,000 |
| 6 | 11.297 | 40,000 |
| 7 | 11.212 | 40,000 |
| 8 | 11.003 | 43,627 |
| 9 | 10.961 | 81,729 |
| 10 | 11.318 | 81,050 |

The times exclude setup, compilation and the initial CPU audit. The range receipts are independent. Within each receipt the prover folds execution segments. Cross-range continuity comes from the pinned journals, derived by checking every boundary in journals.py. There is no final recursive merge of these ten receipts.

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

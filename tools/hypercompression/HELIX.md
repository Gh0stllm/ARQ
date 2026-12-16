# ARQ Helix

**[Helix v13 recursive B300 benchmark](v13/COMPARISON.md)** · [Verify the 223,514-byte merged receipt](v13/receipts/wideparallel/v13-99999-100000.stark) for 99,999–100,000. Eight distinct heights proven across samples. Full historical signature proof outstanding.

**[Helix v12 B300 results](v12/B300.md)** · [Verify the 1,634,563-byte proof](v12/verify-full.sh) covering 64 SLH hash layers at height 100,000. The separate native audit passed 100,000 blocks. A recursive proof of all historical signatures remains open.

**[Helix v11 guest cycle results](v11/README.md#measured-user-cycles)** · Optimized historical signature checks and recursive verifier. Full proof pending. [Profile and limitations](v11/README.md#where-the-guest-cycles-go).

**[Helix v10 results and guest cycles](v10/README.md#guest-cycles)** · 100,000 blocks audited natively, ten linked audit summaries proven and one full signature certificate proven for block 100,000. [Verify the receipts](v10/README.md#verify-the-ten-range-receipts).

Helix is an experiment in making historical changes detectable to an independent verifier. Each Helix Seal links a window of ARQ blocks to its predecessor. A verifier compares that history with a commitment recorded in Bitcoin. Bitcoin miners do not execute ARQ or validate its signatures.

## Helix Genesis · AHP v9

We copied the historical files for ARQ blocks **1–100,000** and read them back independently. All 200 batches of 500 blocks matched the source. The range starts at the first numbered block and excludes the separate genesis configuration and every block after 100,000.

| Measurement | Result |
| --- | ---: |
| Raw commit bytes | 25,672,510,034 |
| Individually published checksums matched | 99,846 |
| Early records without published checksums | 154 |
| Index bytes | 4,000,000 |

SHA-256 of the raw commit files concatenated in height order

`63cccbf541c0f19615dbe169fa4cf7a904ef3b22669ab08e91c0fd2aa724549a`

The [manifest](v9/manifest.json) contains three distinct digests. The archive hash covers raw commits. The index hash covers 100,000 rows, each containing a little-endian 32-bit height and byte count followed by the 32-byte SHA-256 of the commit. The source fold hashes the concatenated 32-byte [batch digests](v9/source-batches.json) in height order. Each batch hashes 500 records. Each record has three little-endian 32-bit fields for height, JSON length and commit length, then the original JSON bytes and raw commit.

Run `python3 v9/check.py` from this directory to check the batch list against the recorded fold. This checks the published list for consistency. Recomputing each digest requires the original files.

### Recursive index receipt

The [223,402-byte receipt](v9/index-1.stark) covers the **index** for heights 1 through 100,000. The first stage hashes 50,000 entries. The next stage verifies that receipt and extends the digest over the next 50,000. The [guest](v9/guest/src/main.rs) checks consecutive heights, bounded lengths and nonzero digest fields. Its journal includes a zero flag for signature coverage. The [verifier](v9/verifier/src/main.rs) pins the guest image, expected interval, total byte count and final digest.

Run these commands from `tools/hypercompression` with Rust and Cargo installed. The verifier runs on a CPU.

```sh
python3 v9/check.py
cargo run --release --locked --manifest-path v9/verifier/Cargo.toml -- v9/index-1.stark
```

The downloaded proof's SHA-256 is `ff0cbf3febea268f16c3dec933d95e0552d672b6c30467c0ce5d880491ba2238`. Optionally supply the original four-million-byte index as a second argument to check its hash and recompute the fold. Starting with 32 zero bytes, each stage computes SHA-256 of the preceding digest concatenated with the SHA-256 of its 2,000,000-byte half. The resulting digest is `baa3b017d528a5a247086eb3a12dc270cb31d945a773a1aaf825c87aae2116a6`.

| H100 SXM measurement | Time |
| --- | ---: |
| First half, split build | 13.50 s |
| Second half including recursion, split build | 11.79 s |
| End-to-end prover invocation, split build | 25.45 s |
| End-to-end prover invocation, standard build | 24.44 s |

The published receipt came from the split build. We partitioned five generated Keccak C++ sources at function boundaries into 58 units and matched their exported function symbols against the standard objects. The standard build also verified its own independently generated receipt. Timings exclude provisioning, compilation, data transfer and archive verification. One run per build cannot establish a speedup. A separate Mac verifier accepted the published proof and [rejected eight altered or incomplete inputs](v9/tests.json).

**Scope.** The 5 MB size target was met for index verification only. Raw block hashes were computed outside the proof. This receipt does not prove that the index entries correspond to authentic ARQ commits, validate signatures, execute transactions, establish finality or restore the archive. Category 5 applies to the paired signature algorithms. End-to-end proof soundness at that level remains unestablished.

## Helix Seal · AHP v8

The [local regtest](v8/README.md) exercised a separate 9,600-block window at heights 95,515–105,114. Fourteen linked 68-byte commitments passed inclusion checks. A five-block replacement removed a pending commitment. A six-block replacement removed a previously accepted commitment. The local verifier kept its prior floor and suspended further seals until recovery.

A quorum analysis found 34,650 ordered pairs of eight-seat quorums sharing exactly four of twelve seats. If these four sign twice and the remaining seats split, both sides can meet the numerical threshold. The test models certificates and does not demonstrate a fork against production consensus.

Run `python3 v8/check.py v8/results.json` to check the saved transaction and inclusion evidence. All Bitcoin tests used isolated regtest. No Bitcoin mainnet publication or ARQ consensus change is part of this research.

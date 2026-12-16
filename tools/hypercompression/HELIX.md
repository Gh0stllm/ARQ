# ARQ Helix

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

The CUDA benchmark targets a recursive receipt under 5 MB for the ordered index. This scope excludes signature verification and state execution. A receipt cannot restore the archive. Category 5 applies to the paired signature algorithms. End-to-end proof soundness at that level remains unestablished.

## Helix Seal · AHP v8

The [local regtest](v8/README.md) exercised a separate 9,600-block window at heights 95,515–105,114. Fourteen linked 68-byte commitments passed inclusion checks. A five-block replacement removed a pending commitment. A six-block replacement removed a previously accepted commitment. The local verifier kept its prior floor and suspended further seals until recovery.

A quorum analysis found 34,650 ordered pairs of eight-seat quorums sharing exactly four of twelve seats. If these four sign twice and the remaining seats split, both sides can meet the numerical threshold. The test models certificates and does not demonstrate a fork against production consensus.

Run `python3 v8/check.py v8/results.json` to check the saved transaction and inclusion evidence. All Bitcoin tests used isolated regtest. No Bitcoin mainnet publication or ARQ consensus change is part of this research.

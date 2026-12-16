# Helix v11 H100 benchmark protocol

The input is the previously archived height range 1–100,000. Work in a new scratch directory. Never run the prover or data extraction against a live validator directory.

1. Run helix-eleven-native TRANSITION audit ARCHIVE SCRATCH/checked.rows with 17 Rayon workers. A successful run must match the pinned archive, index and 7,200,000-byte audit output hashes. The result measures native CPU verification. It is separate from proof construction.
2. Provide index.bin and the public transition.bin in SCRATCH. Use extract.py ARCHIVE SCRATCH to copy a bounded sample from the offline batches, checking every selected length and SHA-256 against the pinned index.
3. Build the v11 CUDA host per README. Use the same H100 SXM, software versions and block 100,000 as the v10 certificate test. The primary comparison uses the internal elapsed time from proving through local receipt verification and writing the proof. It excludes the earlier executor pass. The additional wall times include process startup and input validation.
4. Verify all receipts again outside the proving host. Test missing and altered children. Only a verified 1–100000 receipt would demonstrate full historical certificate coverage.

Example run with a caller-supplied UTC Unix deadline and fresh output directory

```sh
python3 benchmark.py "$BINARY" "$SCRATCH" --stop-before "$DEADLINE" \
    1 2 1-2 100000 99999 99999-100000 3 4 3-4 1-4
```

The first pair predates Category 5. The pair ending at 100,000 includes the dual signatures. The last job tests a second level of recursion across the original signature transition. Time for a join excludes generation of its children. The final serialized receipt size excludes the index, public verification program and source data. Intermediate receipts are retained for reproduction. The 5 MB limit applies to each self-contained root, independent of how many diagnostic files are retained.

## Native audit, completed

The isolated v11 audit passed all 100,000 archived commits, 25,672,510,034 bytes. With 17 Rayon workers and a concurrent CUDA build, the first run took 161.31 seconds. The earlier v10 audit took 234.74 seconds. The v11 run was 31.28% shorter across these two rentals. This observation does not isolate compiler contention, CPU model or network storage effects.

| Heights | Legacy precommits | Paired votes |
| --- | ---: | ---: |
| 1–3 | 12 | 0 |
| 4–79,124 | 316,484 | 316,484 |
| 79,125–100,000 | 175,198 | 169,910 |
| Total | 491,694 | 486,394 |

The roster transition also passed all 16 endorsements. The resulting 7,200,000 bytes have SHA-256 `a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4`, identical to v10. The native audit authenticates signatures. It does not prove execution of all state transitions. The first three blocks have no Category 5 signatures.

### Same-host CPU repeat

A fresh v10 run followed by v11 used the same host, 17 workers, volume and archive. Both outputs matched the original checked.rows byte for byte. The CUDA build continued concurrently, with variable load. The repeat does not establish a universal speedup.

| CPU audit | Elapsed | Rental equivalent at $4.404/h |
| --- | ---: | ---: |
| v10 | 208.76 s | $0.2554 |
| v11 | 167.31 s | $0.2047 |

In this pair v11 took 19.86% less time. These dollar amounts assign the full H100 pod rate to each interval, including the disk estimate. They overlap compilation and must not be added to a rental total. CPU-only pricing would be different.

## First GPU merge

Two separate receipts for blocks 1 and 2 were verified as children in the v11 guest. The H100 generated the [merged receipt](receipts/v11-1-2.stark) in 2.285 seconds (19,305 guest cycles). The resulting 223,514-byte receipt verified independently on a Mac without the two child files. This pair has eight legacy precommits and zero paired votes.

The verifier checks a pinned image and public journal. Rebuilding a merge also requires both children in their expected positions. Negative tests cover missing children, developer mode, swapped children, repeated children, a changed bit, wrong interval, truncation and trailing bytes.

For a trusted local binary and pinned v10 records, verify the merged root without the child receipts using a scratch directory containing index.bin, checked.rows and only v11-1-2.stark. Run the negative tests with the complete receipts directory.

```sh
"$BINARY" verify "$SCRATCH" 1 2
python3 receipt_tests.py "$BINARY" "$SCRATCH" receipts
```

## Category 5 pair

The [99,999–100,000 receipt](receipts/v11-99999-100000.stark) verifies two adjacent certificates under the twelve-seat roster. Together they include 16 ML-DSA-65 precommits, 16 ML-DSA-87 signatures and 16 SLH-DSA-SHAKE-256s signatures. The first leaf took 192.795 seconds and the second 187.919 seconds. The merge took 2.029 seconds. All three receipts are 223,514 bytes each. The final root verifies without the children. Each leaf was also checked separately on the Mac.

These are signature checks inside a RISC Zero program. The proof system itself has separate security assumptions and no claim of Category 5 equivalence. No block outside these two heights is covered by this receipt.

## Two levels of recursion

The [1–4 root](receipts/v11-1-4.stark) consumes the receipts for 1–2 and 3–4. It covers 16 legacy precommits and four paired votes, including block 4 where the signature rule changed. Generation and local verification took 125.677 seconds summed over the four leaves and three joins. The final join used 19,305 guest cycles and took 1.882 seconds. Its output stayed at 223,514 bytes.

[Per-job timings, sizes, hashes and cycles](h100.json) · [Independent receipt test outcomes](receipt-tests.json) · [All published receipt files](receipts/)

## Same-H100 proving comparison

| Block 100,000 | v10 control | v11 |
| --- | ---: | ---: |
| Guest cycles | 186,924,335 | 63,361,334 |
| Prove, check and write | 491.574 s | 187.919 s |
| Prorated at $4.404/h | $0.60136 | $0.22989 |
| Serialized bytes | 223,442 | 223,514 |

Both runs used a single Secure Cloud H100 SXM, template runpod-torch-v280 with image `runpod/pytorch:1.0.2-cu1281-torch280-ubuntu2404`, RISC Zero 3.2.0 and the same CUDA dependencies. Both verified the same 307,012-byte commit, eight precommits and eight paired votes. The v11 journal additionally supports recursion. Timing excludes provisioning, compilation and a separate executor pass. The timings are single observations, with v11 run first. The rate includes $4.39 per hour for compute and about $0.014 per hour for temporary disk. Continuing archive storage is separate.

The v11 guest used 2.95× fewer cycles. The measured proving speedup was **2.62×**, saving 61.77% of the elapsed compute cost. The v11 receipt grew by 72 bytes. The earlier v10 result of 516.338 seconds came from another rental.

The Mac accepted the [fresh v10 control](receipts/cert-100000.stark) and [v11 receipt](receipts/v11-100000-100000.stark) under their respective images. The v10 control SHA-256 is `3fd00c662fe0f1ae3966c502fd24c0f69758f1d33846c72c63239411fbba1ff5`. Use the v10 verifier for that file.

```sh
python3 costs.py h100.json receipts 491.573757193
```

## Validator handover

The [79,124–79,125 proof](receipts/v11-79124-79125.stark) spans the transition from the four-seat roster to twelve seats. The guest checked four legacy and four paired votes before the boundary, eight of each after it, and all four signed releases plus twelve signed acceptances. Handover endorsements are separate from the block vote totals.

| Job | Guest cycles | Prove and check |
| --- | ---: | ---: |
| 79,124 | 32,746,114 | 99.856 s |
| 79,125 including handover | 193,259,546 | 584.500 s |
| Recursive merge | 19,305 | 2.288 s |

All three receipts passed independent local verification. Only block 79,125 carries this one-time handover cost.

To reproduce this sample, run the same benchmark.py command with jobs `79124 79125 79124-79125`. Use a deadline with enough time for both leaves and the merge.

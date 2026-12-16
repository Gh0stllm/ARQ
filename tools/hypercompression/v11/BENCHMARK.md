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

## Third level and independent checks

To extend the 1–4 sample, pass jobs `5 6 5-6 7 8 7-8 5-8 1-8` to benchmark.py. The two four-block children were combined in 1.938 seconds. The [1–8 receipt](receipts/v11-1-8.stark) is 223,514 bytes and covers 32 precommits and 20 paired votes. The complete eight-block job took 530.101 seconds summed over all 15 proof calls. No receipt outside the selected range is needed to verify this root.

All 21 v11 receipts passed both the archive-backed and standalone Mac verifiers. Nine merges produced 18 accepted controls and 72 rejected negative cases, as recorded in [receipt-tests.json](receipt-tests.json). The three disjoint roots cover 12 distinct heights, not the entire chain. Each serialized proof was 223,514 bytes. Intermediate receipts, pinned verifier data, disclosure of the underlying archive and the v10 control are excluded from the root sizes.

## Full-history scenario

The single-GPU scenario below uses actual times for blocks 1–3 and 79,125, the mean of blocks 4–8 and 79,124 for 79,121 ordinary four-seat blocks, and the mean of 99,999 and 100,000 for 20,875 other twelve-seat blocks. It charges for 99,999 binary joins at the nine-merge mean. It assumes one proof per leaf, sequential work and similar timing at untested depths. The sample is small and nonrandom. Larger payloads, extra votes, startup, storage, failures and contention could change the total. This is neither a quote nor a completed run. The earlier v10 estimate extrapolated cycles from a different sample and excluded merges. Use the same-block comparison for a direct measurement.

| Heights | Operation | Guest cycles | Seconds | H100 equivalent | Receipt bytes |
|---|---|---:|---:|---:|---:|
| 1 | Certificate | 2,998,470 | 8.006 | $0.00979 | 223,514 |
| 2 | Certificate | 2,972,537 | 8.258 | $0.01010 | 223,514 |
| 1–2 | Merge | 19,305 | 2.285 | $0.00279 | 223,514 |
| 100,000 | Certificate | 63,361,334 | 187.919 | $0.22989 | 223,514 |
| 99,999 | Certificate | 65,207,032 | 192.795 | $0.23585 | 223,514 |
| 99,999–100,000 | Merge | 19,305 | 2.029 | $0.00248 | 223,514 |
| 3 | Certificate | 2,972,301 | 7.138 | $0.00873 | 223,514 |
| 4 | Certificate | 32,726,823 | 96.268 | $0.11777 | 223,514 |
| 3–4 | Merge | 19,305 | 1.840 | $0.00225 | 223,514 |
| 1–4 | Merge | 19,305 | 1.882 | $0.00230 | 223,514 |
| 79,124 | Certificate | 32,746,114 | 99.856 | $0.12216 | 223,514 |
| 79,125 | Certificate | 193,259,546 | 584.500 | $0.71504 | 223,514 |
| 79,124–79,125 | Merge | 19,305 | 2.288 | $0.00280 | 223,514 |
| 5 | Certificate | 32,394,299 | 101.251 | $0.12386 | 223,514 |
| 6 | Certificate | 31,987,555 | 96.697 | $0.11829 | 223,514 |
| 5–6 | Merge | 19,305 | 2.050 | $0.00251 | 223,514 |
| 7 | Certificate | 32,240,998 | 99.600 | $0.12184 | 223,514 |
| 8 | Certificate | 32,527,087 | 98.933 | $0.12103 | 223,514 |
| 7–8 | Merge | 19,305 | 1.924 | $0.00235 | 223,514 |
| 5–8 | Merge | 19,305 | 2.031 | $0.00248 | 223,514 |
| 1–8 | Merge | 19,305 | 1.938 | $0.00237 | 223,514 |

* 1–2 including child proofs took 18.549 seconds ($0.02269).
* 99,999–100,000 including child proofs took 382.742 seconds ($0.46822).
* 3–4 including child proofs took 105.246 seconds ($0.12875).
* 1–4 including child proofs took 125.677 seconds ($0.15374).
* 79,124–79,125 including child proofs took 686.645 seconds ($0.84000).
* 5–6 including child proofs took 199.998 seconds ($0.24466).
* 7–8 including child proofs took 200.457 seconds ($0.24523).
* 5–8 including child proofs took 402.486 seconds ($0.49238).
* 1–8 including child proofs took 530.101 seconds ($0.64849).
* On block 100,000 the v10 control took 491.574 seconds ($0.60136). The observed speedup was 2.62× (61.77% lower time cost).

Illustrative single-GPU scenario using observed mean times per era and 9 merges
* 100,000 leaves ≈ 3,274.7 GPU-hours, $14,422
* 99,999 merges ≈ 56.4 GPU-hours, $248
* Combined ≈ 3,331.1 GPU-hours, $14,670

## Rental scope

The one-H100 pod ran about 48½ minutes before deletion, including compilation, CPU audit repeats, the v10 control, execution passes and v11 proving. At the stated rate this is approximately $3.56 for the rental. The provider had not posted the itemized bill at the first post-deletion check. The earlier v10-only pod was billed $1.89 for about 25.8 minutes. The workloads differ. The 21 v11 prove-and-check intervals alone totaled 1,599.49 seconds and 525,567,841 guest cycles, equivalent to about $1.96. This amount is part of the rental. The existing archive volume remains separate.

The CUDA build divided generated Keccak C++ translation units at function boundaries after checking that concatenation restored the source. Both versions used the same compiled dependencies. Peak device memory sampled once per second was 27,171 MiB for the v11 jobs and 27,601 MiB for v10. These are device-wide samples, not exact allocator maxima.

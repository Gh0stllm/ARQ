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

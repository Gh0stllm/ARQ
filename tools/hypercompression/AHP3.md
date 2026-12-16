# AHP3 compression experiments

Reversible data compression and proof aggregation answer different questions. The original inputs remain necessary for historical retrieval. The two codecs below are experimental. No claim of being the first to use multiproofs, radix packing or dictionary compression is intended.

## Implicit hypertree reconstruction

For an ARQ successor vote, the decoder knows its signed message, SLH-DSA public key and signature randomness. It derives the three upper hypertree coordinates from SHAKE256 using the [FIPS 205](https://csrc.nist.gov/pubs/fips/205/final) message construction. It caches WOTS signature bytes by seat, layer, tree and leaf. For each authentication node it does one of three things, in deterministic order.

1. Reuse a known node at its exact position.
2. If both children were previously exposed, hash them using the public seed and the correctly encoded tree address.
3. Otherwise consume a literal from the archive.

The encoder follows the same schedule, checking each prediction against the original bytes before omission. The decoder needs no explicit offsets for predictions. The 768 bytes of public SLH keys are included. A conflict stops encoding. The decoder checks each frame digest. Verify the final stream against an independently trusted digest before use. This format is specialized for canonical successor history with a fixed roster and at most 9,600 blocks. It has no random access and needs substantial RAM. Keep original data. No signature checks are removed from consensus.

[Local benchmark](forest-95515-105114.json) on 9,600 blocks. 3,031,816,644 bytes became 2,810,320,586 bytes. This saved 1,988,458 bytes beyond AHP2H. Decoder predictions reused 79,233 WOTS parts and 911,936 authentication nodes and reconstructed 12,706 more nodes from children. Every block was compared byte for byte in memory. Reopening and decoding the file matched the pinned audit digest. This comparison reuses the previous native audit.

## Receipt codec

sealpack.py operates on complete serialized receipts. It identifies repeated runs of at least three aligned words, stores distance and length, and packs remaining field-sized literals as base-2013265921 numbers in groups of 160. Outliers use explicit escapes. The header contains a SHA-512 corruption check. The compression format confers no trust. Always verify the restored receipt and its expected journal independently.

The existing [projection receipt](recursion/RESULTS.md) shrank from 223,458 to 209,325 bytes. The recovered receipt matched the original and passed verification. This receipt proves facts about a summary and does not contain all block records.

## Usage

See WINDOW.md for prerequisites. VIEW must also contain category-public.bin. Use new output paths. For the public vote experiment see recursion/pair.

```sh
python3 -B forest_run.py history.ahp3 --view VIEW
python3 -B forest_run.py history.ahp3 --restore NEW_DIRECTORY
python3 -B sealpack.py receipt.stark packed.seal3
python3 -B sealpack.py packed.seal3 restored.stark --decode
ARQ_VIEW=VIEW python3 -B -m unittest test_forest test_sealpack
```

# ARQ Hypercompression Engine · AHP1

Standalone experimental codec for one finalized ARQ commit file per height. Preserves original bytes, including votes, proposals, signatures, model payloads and transaction bodies present in those files. Excludes replicas, node databases, genesis configuration, side indexes, filesystem metadata and external model files. Keep the originals. The codec does no consensus verification, chain replay, signing or Bitcoin publication.

## Reproduce

Linux, Python 3.9+, libzstd. Use a trusted offline snapshot. VIEW contains blocks/H.json and archives/H.commit. EARLY contains the numbered original commits for heights 1–154. A public JSON projection alone cannot reproduce these blocks.

```sh
python3 -B -m unittest -v
python3 ahp.py VIEW --early EARLY --end 104923
python3 ahp.py VIEW --early EARLY --end 104923 --save history.ahp
python3 ahp.py history.ahp --restore NEW_DIRECTORY
python3 repack.py history.ahp smaller.ahp
python3 bitcoin_cost.py 390000
```

Default benchmark discards each frame after decoding and comparing it. Save mode uses exclusive creation. Verify the completed file's SHA-512 against the trusted run output before use. Keep an independent record of the expected height range. On failure discard partial output. Restore writes H.commit into a new directory. Do not restore into a node. Allow several GiB RAM and adequate space for each copy. Different libzstd versions may emit different streams.

For a live read-only mirror, --guard checks Linux I/O pressure, available RAM, load and recent head-file modification periodically and yields or exits. The guard does not reserve resources. Use external limits and idle I/O priority. sweep.py VIEW 104412 512 compares compression levels with the live guard. Keep the CPU-intensive repack step offline.

## Format

Little-endian ARQ-AHP1 magic, first and last heights (uint64). Each frame carries four uint32 fields (count, original metadata length, compressed metadata length, opaque length), SHA-256 over concatenated uint32 lengths and raw commits, one Zstd metadata frame and opaque bytes. Decode in order. Up to 64 blocks per frame. Each metadata entry begins with uint32 prefix length and uint8 vote count followed by the prefix. V1 uses the complete commit as prefix. For V2 the prefix ends after the Category 5 vote count.

Each vote stores its 203-byte message in metadata, then two uint32 references. The opaque stream contains the next 29,619 bytes of the vote, followed by any literal 2,400-byte sections. Each of the last two SLH-DSA hypertree layers is compared by exact byte equality across votes. Zero means read a literal and append it to the dictionary until 650,000 entries. Positive references are one-based. Frames depend on earlier dictionary contents. No external dictionary. See [FIPS 205](https://csrc.nist.gov/pubs/fips/205/final) for the signature structure.

## Bitcoin model

Estimate one exact-funded P2TR commit and one reveal per 390,000 bytes, with 32 bytes of chunk metadata and a single 64-byte signature per transaction. Includes push and witness overhead, with conservative rounding for short final pushes. See [BIP 141](https://bips.dev/141/), [BIP 342](https://bips.dev/342/) and [Core transaction policy](https://github.com/bitcoin/bitcoin/blob/master/src/policy/policy.h). Excludes UTXO preparation, extra change, fee bumps, congestion and archive discovery infrastructure. This is an illustrative size calculation. Relay and inclusion are uncertain, especially at this volume.

A separate checkpoint estimate uses a 75-byte data output carrying a tag, height and SHA-512 digest. It timestamps a commitment. Recovery requires independent archive storage. Bitcoin does not enforce ARQ's state transitions.

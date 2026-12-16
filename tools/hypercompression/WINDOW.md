# AHP2 local window

Use trusted copies of blocks/H.json and archives/H.commit in a local folder. For this experiment H ranges from 95515 through 105114 inclusive. No node connection is needed. Install Python 3.9+ with libzstd or the Python zstandard wheel (tested with 0.23.0). The paid publication estimator makes no network requests.

Run from tools/hypercompression. VIEW, OUT, PUBLIC_ROSTER and NEW_FOLDER denote local paths. OUT and NEW_FOLDER must be absent. Keep enough space for three candidate archives and a restored copy. All scratch files and source block data stay outside the repository.

```sh
python3 -B -m unittest -q test_ahp test_repack test_v2 test_report2 test_window2
python3 -B window2.py VIEW OUT --first 95515 --last 105114
python3 -B window2.py OUT/ahp2h.bin NEW_FOLDER --restore
python3 -B local_votes.py VIEW 95515 105114 ../../target/release/examples/ai-certificate PUBLIC_ROSTER
```

Check the two audit digests, all archive sizes and paired vote totals against the report. The native binary is built from bin/arq-cat5/examples/ai-certificate.rs. The verifier checks the successor roster, ML-DSA-87 and SLH-DSA-SHAKE-256s. The driver checks the body hash, parent continuity inside the range and signed statements against published rows. It does not replay the VM, establish the first parent independently, validate legacy precommits or check omitted blocks.

## Three reversible variants

AHP1 deduplicates two final hypertree layers and groups metadata by frame. AHP2 also indexes repeated 32-byte authentication nodes, isolates hint bytes, and uses SHA-512 frame checksums. AHP2H represents the 83-byte ML-DSA-87 hint as a subset of 2,048 positions. It stores the cardinality k and combinatorial rank using the minimum whole-byte width for C(2048,k). An escape stores all 83 bytes on unrecognized inputs. No probability assumptions are required for decoding.

## Verify one block

Use Python's standard library and an independently obtained window root. Example with the final block and the matching original commit file:

```sh
python3 verify_window.py EXPECTED_ROOT OUT/window.index 105114 VIEW/archives/105114.commit OUT/105114.proof
```

The window header binds the absolute start and end heights. The index contains one SHAKE256 subtree digest per eight commits. Leaves bind the chain, absolute height, length and original bytes. The proof uses relative positions inside the window. Domain tags separate leaves, padding, inner nodes and bounds. Verify against a trusted root. Anyone can manufacture a different archive with a self-consistent root.

The index cannot restore blocks or certify execution. Each membership check needs the original block and an opening. A compact recursive validity proof for the ARQ state machine remains research work. Bitcoin fees use the commit/reveal assumptions in README.md and exclude congestion and funding overhead. No Bitcoin publication has taken place.

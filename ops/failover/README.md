# Independent validator failover experiment

Staging only. This directory leaves the mainnet validator and its signing policy unchanged. Do not install these binaries on a production seat or copy any live keys into this test.

Four workers run with separate databases, signing journals, local archives and peer endpoints. Each has only its own signing material and the public roster. No common rounds directory, controller-issued participant list or fifth voter is used. Each worker decides locally when it has three matching votes. A two-seat partition must stop. Recovery replays sequential certificates and executes each payment against the local parent.

The workload is a finite sequence of signed ARQ transfers on a disposable ledger. Each seat has the same ordered transaction hashes, so there is exactly one eligible body per height. This isolates failover from transaction ordering. It does not solve view changes with competing live proposals. The test driver schedules faults and measures progress. It cannot finalize a block.

Keep the build and runtime directories private and outside Git. They contain disposable secrets. Publish source and sanitized measurements only.

## Reproduce on Linux staging

Use the repository's pinned Rust toolchain, a populated Cargo cache, the x86_64-unknown-linux-musl target and rust-lld. The build machine needs Python 3.10 or newer. Use Python 3.12, OpenSSL 3 and systemd on the x86-64 Linux staging server. The shell wrapper creates a transient low-priority service with a private loopback network and temporary storage. It limits the entire trial to four CPU equivalents and 2 GiB.

From the repository root run the following on the build machine.

```sh
umask 077
base=$(mktemp -d)
python3 -B ops/failover/build.py "$base/build"
cp ops/failover/{peer.py,trial.py,contabo.sh} "$base/build/"
```

Transfer only trial.tgz and those three scripts through an authenticated private channel into an empty private staging directory. Verify the transfer hash. Run the following there with privileges to start a transient unit.

```sh
bash contabo.sh 35 40
```

The numbers select the last height and a synthetic 40 ms delay per peer fetch. Three bootstrap blocks initialize the test chain. Height 4 activates the isolated roster. Heights 5–35 carry batches of one to three real signed test transfers each. The disposable payment key stays on the build machine. Each ordinary proposal starts at two suppliers and is available from any replica that fetched it. At height 20 all four start with the body to isolate quorum loss from body availability.

Each worker pulls from its peers over mutually authenticated TLS 1.3 with pinned certificate fingerprints. TLS uses conventional test certificates. Block security uses the existing ML-DSA voting quorum and Category 5 dual signatures. The Rust driver checks the pinned workload digest, executes the candidate and uses the existing durable signing journal. A valid three-seat prevote quorum precedes precommit. Three matching precommits precede Category 5 signing. Archive verification and re-execution precede catch-up. Quorum subsets can differ. Compare state roots and signed contents across seats rather than expecting identical archive bytes.

The injector stops each seat for two blocks, interrupts a prevote, partitions both pairs, heals them, isolates one seat, stops another for six blocks and interrupts a precommit. Time with no quorum is reported separately. A third durable commit is the timing measurement, so variation in signing and transport can shift completion relative to the five-second slot. Each history is audited from genesis. The negative controls use detached copies and restore the original proof before a final positive control.

## Four-host rehearsal

Use a fresh private staging directory with no previous trial state. Extract only the newly built trial archive into it and place peer.py and trial.py alongside the extracted files. On a trusted provisioning machine, substitute the private tunnel addresses in seat order.

```sh
umask 077
start=$(($(date +%s)+900))
python3 -B trial.py 35 0 --split-for-hosts "$start" 10.11.0.1 10.11.0.2 10.11.0.3 10.11.0.4
```

Send only seat0 to host 0, seat1 to host 1 and so on. Each directory contains its own test secrets. Keep the combined archive off the hosts. The staging certificates last one day. Allow only the four tunnel peers to reach TCP port 39120 plus the destination seat number. Keep clocks synchronized. Run each worker as a separate unprivileged account in its own directory with `python3 -B peer.py`. Capture stdout separately and restart with the same state. The worker stays available to serve late peers after the last height. Stop it after every peer catches up. For seat number N, run `./arq-local-validator audit-seat . N` in its directory. Compare every root and audit height. Destroy test secrets after the rehearsal.

## Limits before promotion

The single-machine harness simulates link cuts at the application layer. It shares a kernel, user and disk. The split mode prepares individual seat directories for a later physical test. Its clocks and peer latencies must be measured there. The fixture uses a pinned workload in round zero and does not accept arbitrary wallet traffic. Production requires a reviewed proposal and view-change protocol for different mempools, private per-host key generation, safe key migration without duplicate signers, independent storage recovery, and testing with the RPC, AI and bridge services. Never run the staging fixture with a production roster.

## Lossless archive rehearsal

The optional [offline packer](cold.py) runs outside block production on copies of finalized V2 certificates. It preserves every byte, including all signatures. Each segment has a separately trusted SHA3-512 manifest digest. It uses Zstandard when smaller and a systematic (4,2) Reed–Solomon code. The four equally sized pieces are A, B, A+B and A+2B over GF(256) with reduction polynomial 0x11d. Any two distinct intact pieces reconstruct the segment. The manifest must be retained separately.

Use Python 3.10 or newer with the zstd executable. Run from this directory with a directory of contiguous height.commit files. Output directories must be new.

```sh
python3 -B -m unittest test_cold test_peer
python3 -B bench_cold.py /path/to/copies 70998 76
python3 -B cold.py pack 70998 16 /path/to/copies sample
```

Save the printed digest in a trusted catalog independent of the archive. Supply that digest, the manifest and any two good pieces to recover into a new directory.

```sh
python3 -B cold.py restore "$trusted_digest" sample restored
```

For a real deployment the recent recovery window should stay local in full. Use one verified canonical certificate stream for all four pieces. Different valid quorum subsets may have different bytes. Mixing separately packed histories will fail validation. The manifest digest needs independent authentication and the recovered blocks still require the usual consensus checks. Distribution, catalog replication, read routing, repair and pruning are outside this experiment. Never delete a source archive on the strength of this output alone. The tool has no deletion or production write path.

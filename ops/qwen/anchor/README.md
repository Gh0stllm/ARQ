# Qwen receipt anchoring on a disposable ARQ ledger

**Staging only · 13 December 2026.** The experimental batch format met the five-second deadline in this run. The later [mainnet deployment](mainnet/) uses the shared native payment format instead of this standalone transaction. The [live EVM decoder](../../../crates/evm/src/live.rs) takes one signed transaction per proposal, and [native transfer batches](../../../crates/state/src/batch.rs) accept transfers only. Under continuous demand, one standalone anchor per minute would consume one of twelve scheduled blocks. A payment could wait an extra five seconds.

See the [follow-up shared-block trial](shared/) for receipt commitments alongside native and EVM payments without an extra transaction.

## What was committed

At staging height 6 a protected account sent itself a zero-value EVM transaction containing a commitment to 28 signed test answers. The transaction used 21,620 units of trial gas. No mainnet funds or public chat traffic were involved.

- Trial transaction `0x3ca33583090ac94eb3de39dc303af4e07f24b864e0422d6f0d3212910ad56cfd`
- Commitment `6541c9bf6d73c556c959dc5f6236a5d9b755e4e88d16d369dfdc226fad865bd0`
- Inputs in order are the 16 [four-core receipts](../evidence/receipts.jsonl) and 12 [two-core receipts](../evidence2/receipts.jsonl). The recorded output limits were 64 and 128 tokens respectively. The verifier checks the question, answer, parent, session, model settings and eight signatures per receipt against each recorded roster.
- [Merkle encoding](merkle.py) uses SHA3-256 with separate domains for indexed leaves, ordered nodes and the count-bound final root. Odd levels duplicate the last node. The 41-byte calldata contains the five-byte ASCII tag ARQQ1, a four-byte little-endian count and the root. An inclusion path establishes that a receipt belongs to the batch. The AI replicas attest to the answer. The chain validators never run Qwen in this experiment.

## Contabo load test

The isolated unit ran at low priority on four CPUs with a 3 GiB memory limit. It had its own network namespace, disposable keys and four validator databases. It depended on the live timing guard. Each trial block required all four dual signatures. The validator rejected corrupted ML-DSA-87 and SLH-DSA-SHAKE-256s approvals independently. All four archive audits ended at height 18 with identical snapshots.

The [trial log](trial.jsonl) records 7,208 successful standard EVM payments and seven protected anchors. Six additional batches used 10,000 synthetic hashes each to stress inclusion proofs. The test verified 60,028 paths in all. It did not generate 60,000 model answers.

| Payments per trial block | Payments alone | With one anchor |
| ---: | ---: | ---: |
| 1 | 2.777 s | 2.672 s |
| 3 | 3.174 s | 3.187 s |
| 100 | 2.850 s | 2.978 s |
| 500 | 2.959 s | 2.977 s |
| 1,000 | 2.946 s | 3.311 s |
| 2,000 | 2.844 s | 3.212 s |

Times run from scheduled start to publication in the trial gateway. The first standalone anchor took 2.642 s. The load pairs alternated order, one observation per condition. Load blocks used pre-signed transactions submitted directly to consensus. Only the standalone anchor went through gateway admission. These timings exclude signing, model execution, remote RPC and end-user queueing. They do not measure sustained mainnet throughput.

## Simultaneous mainnet observations

The [observation log](mainnet.jsonl) covers heights 60694–60724. The host rechecked archived Category 5 votes from all four validators. The table uses only blocks proposed and published entirely within the indicated windows. The latest validator file timestamp approximates local commit time.

| Metric | Before · 17 blocks | During · 13 blocks |
| --- | ---: | ---: |
| Mean proposal spacing | 4.999 s | 5.003 s |
| Maximum proposal spacing | 5.012 s | 5.035 s |
| Mean proposal to last commit | 3.029 s | 3.253 s |
| Maximum proposal to last commit | 3.305 s | 3.683 s |
| Longest interval between public updates | 5.216 s | 5.616 s |

The sample is too short to attribute the increased commit latency to the trial or guarantee unchanged performance. A rollout would need a compatible way to include the commitment alongside normal payments and sustained testing with live-style admission, payment queues and signing costs.

## Recheck the evidence

Run from the repository root with Python 3.11+ and Rust.

```sh
cargo build --release --locked -p arq-cat5 --example ai-certificate
python3 ops/qwen/anchor/test_merkle.py
python3 ops/qwen/anchor/check.py
```

The checker verifies the public AI certificates, reconstructs the recorded commitments and inclusion paths, and recalculates timing statistics. The JSON logs are measurements from the trial. Independent consensus replay requires a fresh isolated run. The temporary validator keys and databases are excluded.

For a new run follow the [EVM trial prerequisites](../../../evm/), including Node dependencies, cached Cargo dependencies and the x86_64 Linux musl target. Use a fresh private directory outside the repository. The bundle contains disposable signing keys. Keep it private. The host runner expects the ARQ timing guard and the same CPU layout.

```sh
python3 ops/qwen/anchor/build.py "$PRIVATE_RUN_DIR"
sh ops/qwen/anchor/run.sh "$PRIVATE_RUN_DIR/anchor.tgz" ssh "$TRIAL_HOST" > "$PRIVATE_RUN_DIR/trial.jsonl"
```

The read-only observer runs alongside the installed guard module with a start and end mainnet height. Choose a window including the preceding baseline and both guard heights in the trial log, then save its output as mainnet.jsonl in the same private directory and pass that directory to check.py.

# Resumable Qwen on Contabo staging

This disposable ARQ network ran Qwen3 1.7B Q4_K_M during block validation on 13 December 2026. Mainnet continues to anchor certified Qwen receipt hashes. The staging transition rejects the mainnet chain ID. All four seats, the payment generator and the four CPU inference processes shared one machine.

## Timing and limits

Use **20 tokens per warm continuation** as the next staging target. Across the sweep, endurance and confirmation runs, 24 was the highest repeated size with no five-second misses. One 24-token block used 4.729 seconds, crossing the 4.65-second backoff threshold. The 40-token result came from a single slot.

| Tokens generated in a slot | Samples | Mean seconds | Longest seconds | Missed five seconds |
| ---: | ---: | ---: | ---: | ---: |
| 20 | 27 | 3.496 | 4.467 | 0 |
| 24 | 21 | 3.647 | 4.729 | 0 |
| 28 | 11 | 4.185 | 5.525 | 1 |
| 32 | 19 | 4.089 | 5.047 | 1 |
| 40 | 1 | 4.606 | 4.606 | 0 |
| 48 | 1 | 5.445 | 5.445 | 1 |

The final five-prompt run began with a 24-position budget and reduced it to 20 at height 120. All 36 slots finished in time. The mean start interval was 5.0000 seconds and the longest was 5.0001. Three signed transfers landed per slot. Across 180 scheduled seconds the run emitted 638 tokens, or 3.54 tokens per second including prompt processing. All 638 IDs matched the corresponding prefixes of the first five-prompt run. There were 2,260 generated tokens and 373 payments across the whole benchmark including the model upload.

All four seats replayed from genesis to height 151 in 134.55 seconds after the last restart. Their terminal root was `6f101e81a5fae685cc1f9ef108aee3befdd20a3e19ea61e76008d04dd81ce9a0`. The independent checker reconstructed all 147 measured roots from height 5 onward.

During the test, 219 mainnet proposals at heights 61,659–61,877 averaged 5.0002 seconds apart. The 95th percentile was 5.013 seconds and the longest interval was 5.028 seconds. The preceding 55 intervals averaged 5.0000 seconds. Mean time from proposal to public archive rose from 2.634 to 2.713 seconds. The longest gap between public updates was 6.419 seconds. All 276 observed mainnet heights including the baseline and two trailing blocks passed the four-seat signature and timing checks. These observations cover concurrent staging load on the host. They cannot establish the effect of activating the transition on mainnet.

The rate sweep deliberately pushed past five seconds. The controller reduces future work by four positions when a block takes over 4.65 seconds in the five-prompt runs. A prompt consumes positions in its first slot. A prompt too large for the reduced budget is deferred in the confirmation run. A payment-only block can advance the ledger with an unfinished job. A late block cannot be undone by this controller.

Times include wallet signing, proposal assembly, four local validator processes, inference, voting, persistence and checking archive framing. The subsequent tip comparison, rebuilding workers and separate cold audits are outside the measured duration. The scheduled start times expose extra delays. The harness restarts the schedule after a deadline miss and between separate sweep phases. These are fixed-length greedy generations with EOS ignored to keep work measurable. A token is a model vocabulary entry. Longer outputs can include text after the normal stopping point.

## What each validator checks

1. Heights 5–38 contain 1,107,409,472 model bytes across 34 chunks. The protocol fixes each chunk hash and order. Every upload also carries a signed transfer. Workers reconstruct the GGUF from seat 0’s archive, verify the image digest and share the read-only model file. Each validator checks its own certified archive during replay.
2. A signed zero-value model call specifies the prompt IDs and output budget. The state transition checks the network, parent, height, sender policy, nonce, expiry, fees, model, input bounds and payment batch. A continuation carries the original request digest and the exact token offset.
3. Each seat runs its own local CPU process over private loopback before voting. The proposal contains the requested work. Validators derive the tokens. State commits to the native ledger, model, runtime, chunk manifest, decoder source, request, prompt and generated IDs. A warm cache accelerates a continuation. Replaying the prefix rebuilds the cache.
4. Every measured block carried all four Category 5 vote pairs (ML-DSA-87 and SLH-DSA-SHAKE-256s). Trial wallet transactions use the existing ML-DSA-65 policy. The block certificate covers the resulting state root and the proposal. The guard independently checked mainnet archives with the public mainnet roster.
5. Block 43 opened a 40-token job. Block 44 carried only payments. After all four inference processes stopped and the model was reconstructed from blocks, height 45 resumed from token four. The 40 tokens matched an uninterrupted generation. The trial also rejected the wrong height, duplicate opening, stale cursor, foreign request, repeated upload and malformed payment.

The trial allows one active job, 80 prompt IDs, 240 output IDs and a protocol ceiling of 64 tokens per step. That ceiling permits overload tests. It exceeds the measured timing budget. Prompts and outputs are public. The pinned llama.cpp b13171 kernel, local environment and same-host CPU behavior are trusted for this test. Different architectures, library changes, large cold prefixes, competing prompts, network latency and independent operators need separate validation. Before deployment, enforce a conservative protocol limit, test cross-machine determinism and guarantee a decision to defer work **before** any vote if a slot is at risk. A Category 5 certificate authenticates the votes. Its signatures alone cannot demonstrate correct model execution.

## Verify the evidence

From the repository root, use Python 3.11+, the workspace Rust toolchain and a recent Node.js release.

~~~sh
cargo test --locked -p arq-state --features qwen-execution-trial
npm ci --prefix evm --ignore-scripts
node evm/verify-qwen-stage.mjs
python3 -B ops/qwen/consensus/report.py ops/qwen/consensus/evidence
~~~

The [independent verifier](../../../evm/verify-qwen-stage.mjs) checks the trial roster, the original signed prompt, three signed transfers, four dual signatures at height 45 and a changed-token negative control. It also reconstructs the measured state roots from the fixed payment workload, job IDs and token logs. The [report](report.py) checks contiguous observations, audit agreement, prompt repeats and timing statistics. Full execution replay requires the host archives and pinned runtime. The [evidence](evidence/) contains selected public certificate material and measured logs. Private trial keys, model binaries and raw state directories are excluded.

## Repeat on an isolated host

The operator needs the exact model and runtime archive identified by [manifest.py](manifest.py) at /opt/arq-qwen/model.gguf and /opt/arq-qwen/runtime.tgz, the runtime libraries used by [workers.py](workers.py), and the running [mainnet safety monitor](../guard.py). The launcher requires the host's ARQ paths, systemd, CPU IDs 4–9, 9 GiB of available memory and permission for transient units. The monitor reads mainnet separately. Staging has a private network, a six-core quota, low scheduling priority and no access to the live ledger or signing directories.

Use a fresh short path on the build machine, the x86_64-unknown-linux-musl Rust target and the locked dependencies in the Cargo cache. The generated fixture contains disposable signing keys. Keep the bundle and working directory private. Use a new run ID for each new chain. Run each phase once in order on the same host, checking its terminal audit before continuing.

~~~sh
set -eu
q=ops/qwen/consensus
python3 "$q/manifest.py" /path/to/model.gguf | diff - crates/state/src/qwen_chunks.txt
work=$(mktemp -d)/trial
python3 -B "$q/build.py" "$work"
sh "$q/run.sh" test01 upload "$work/trial.tgz" ssh HOST > upload.jsonl
sh "$q/pack_stress.sh" "$work/stress.tgz"
sh "$q/run.sh" test01 stress "$work/stress.tgz" ssh HOST > sweep.jsonl
sh "$q/run.sh" test01 endurance "$work/stress.tgz" ssh HOST > endurance.jsonl
sh "$q/run.sh" test01 confirm "$work/stress.tgz" ssh HOST > confirm.jsonl
~~~

Record overlapping windows using [observe.py](../anchor/observe.py) with the guard on the Python import path. Start before upload and finish after the last replay. Pass the logs to [collect.py](collect.py) and split the joined output at a whole line into mainnet-1.jsonl and mainnet-2.jsonl for the report. A fresh chain has different keys, transaction IDs, roots and timing. The independent verifier pins the published fixture.

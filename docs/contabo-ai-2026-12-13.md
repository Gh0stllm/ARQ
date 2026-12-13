# ARQ resumable GPT-2 · Contabo staging

On 13 December 2026, a disposable four-seat chain produced 300 GPT-2 tokens and 30 signed payments in 15 scheduled slots. Each slot began on a five-second monotonic schedule. All four seats signed each mixed block using ML-DSA-87 and SLH-DSA-SHAKE-256s, alongside the ordinary quorum. See [slot timings, IDs, digests, roots and rejection logs](contabo-ai-2026-12-13.jsonl).

| Metric | Observed |
|---|---:|
| Output per slot | 20 tokens |
| Slots completed by deadline | 15 / 15 |
| Median / maximum preparation through commit | 3.311 / 3.922 s |
| Scheduled wall time | 75.000 s |
| Maximum reported child RSS | 198,116 KiB |
| Full history audit on four seats in parallel | 14.156 s |

The measurement includes signed requests and 1–3 signed transfers, fresh processes, model loading and hashing, independent CPU execution, peer communication, signing, certificate verification and durable writes. The readback and secondary audits occur outside commit timing. This trial proposes the body directly, without an extra serial admission preflight. Slots are scheduled every five seconds. Commit times vary within those slots.

The four processes shared a single 12-vCPU Contabo host. The trial used private networking, disposable keys, a 700% CPU quota and a 3 GiB memory ceiling. These are short, single-host measurements. The peak is the maximum for a child process, not combined memory. No public RPC, mainnet keys, real fees or production validator changes were involved.

## Execution in the original 20-token profile

The trial feature refuses mainnet. Each validator reads the pinned 127,716,426-byte image reconstructed from the [certified mainnet archive](../contracts/gpt2-archive/README.md) and checks its SHA3-256 before every slice. The test chain pins this image as a network parameter. It does not repeat the 2,323 original upload transactions. The validator computes all transformer passes. Only token IDs are needed at the client.

One signed open call specifies 1–12 input IDs and 1–100 output positions. The trial has one active request. The sender pays a fixed, signed amount at admission, in native base units, equal to 100000 + 80000 × (prompt length − 1) + 110000 × output length. Subsequent steps bind chain, height, parent state, request hash and exact cursor. No caller supplies a result. A payment batch and the AI transition commit together or both roll back. Standard payment blocks may intervene.

Each state root commits the prompt, output IDs, cumulative score digest and a digest of the per-layer key/value tensors needed to resume. The cache is in the snapshot and is released when the job finishes. A node can reconstruct it from certified history. The trial does fixed-length greedy decoding, so repetition and mid-sentence endings remain possible. It needs a proposer scheduling steps to make progress. A sustained-load test at scale and a production fee and admission policy would be needed before activating public service.

Three inputs of 5, 4 and 12 tokens ran for 100 outputs each. An uninterrupted NumPy integer implementation independently matched every selected ID and each cumulative digest over the 50,257 scores per position, covering 15,077,100 score values. Tests also rejected malformed jobs, signatures, stale cursors, a corrupt cache, and separate mutations of each Category 5 signature. A fresh replica replayed block 6 onto a block 5 snapshot. All four histories replayed from genesis to the same block 19 root.

## Reproduce

From a checkout with the locked dependencies cached, Rust's x86_64-unknown-linux-musl target and rust-lld, build into a new private directory outside the checkout. The Linux test host needs systemd, Python 3, x86-64-v3 and the public image at the path used by the validators. Keep the archive private. It includes the disposable signing material.

```sh
python3 scripts/build-ai-trial.py /private/tmp/arq-ai-test
sh scripts/run-ai-trial.sh /private/tmp/arq-ai-test/ai-trial.tgz ssh staging
```

Use fresh fixtures for new histories. The log records the unique chain and roster for each run. For the once-through checkpoint test set ARQ_TRIAL_MODEL to the recovered binary and run `cargo test --locked -p arq-state --features ai-trial`.

## Sponsored browser runs

A second isolated chain used a dedicated test wallet for AI calls. Chrome submitted “Once upon a time” twice. The [sponsored job log](contabo-ai-sponsored-2026-12-13.jsonl) shows two different request hashes. Each generated 41 tokens over three blocks (20, 20, 1). The sponsor paid 0.004850 test ARQ once per job. The checks read the new balance and nonce on all four seats, and both responses matched the independent 41-token prefix and score digests.

The first job took 3.639, 3.683 and 3.076 seconds per block. The second took 4.184, 3.984 and 3.339 seconds. These timings include state readback. Output appears in groups when a block commits. The short run supports roughly four tokens per second for the whole chain at the configured slot target. A queue of users would share that capacity.

The client sends token IDs and receives the committed outputs through a loopback server and SSH. It downloads a pinned tokenizer and UI assets only. The server reads the four validator results and counts dual votes. The browser trusts this operator endpoint. A public deployment would need persistent sponsor storage, abuse controls, authenticated receipt verification and a separately authorized mainnet upgrade and funding.

The trial sponsor enforces a single 100 ARQ rolling 24-hour budget in SQLite. It reserves the entire fixed quote before signing. Confirmed jobs count for 24 hours after acknowledgment and unresolved reservations keep counting. This protects a single service with one persistent database. The disposable test database disappears when the transient chain ends. The cap neither grants funding nor authorizes spending wGH0ST. The test suite checks a 48-way race for one remaining reservation, restart, duplicates, rolling expiry and invalid bounds.

### Operator preview

Use a new fixture for each console session. Obtain the [pinned tokenizer](https://huggingface.co/openai-community/gpt2/blob/607a30d783dfa663caf39e06633721c8d4cfcd7e/tokenizer.json) at `sites/explorer/ai/tokenizer.json`. The operator script checks its SHA-256. Leave the validator model on the test host. The SSH command must accept a remote shell command and stream standard input and output.

```sh
python3 scripts/test_ai_budget.py
python3 scripts/build-ai-trial.py /private/tmp/arq-ai-console --console
python3 scripts/ai-console.py /private/tmp/arq-ai-console/ai-trial.tgz ssh staging
```

Open the printed loopback address on the operator machine. The test unit lasts up to one hour. It starts a new block on demand and schedules further slices five seconds apart. This console and the continuously paced benchmark are separate disposable networks. Never reuse a fixture to sign a competing history.

## Accelerated profile · 100 tokens per block

A new disposable chain used the opt-in `ai-fast-trial` feature. Its step, state and signed request tags end in H1 so the two profiles cannot be mixed. The validator processes up to 100 token positions per block, and up to 200 outputs per job, preserving 12 input tokens as the upper bound. The 20-token profile is still available. Both refuse the production chain ID.

The [accelerated Contabo log](contabo-ai-100-2026-12-13.jsonl) contains the 12 scheduled blocks and a separate four-seat replay. Six sequential 200-token jobs covered three prompts twice. Each slot included a signed payment batch of one to three transfers, totalling 24 payments. All 12 met the five-second deadline with four dual signatures. Median preparation through commit was 3.928 s, maximum 4.418 s. Peak child RSS was 212,916 KiB. The four full-history audits agreed after 19.412 s. A separate recovery process accepted the original certified checkpoint and rejected mutations of either signature.

The sustained rate over this 60.00014 s trial was 20 tokens/s rounded, across the whole chain. It delivered groups of 100 after consensus. The short trial does not measure sustained public load or many simultaneous users. A second network ran a [sponsored browser request](contabo-ai-sponsored100-2026-12-13.jsonl) for 200 outputs. The browser measured 10.419 seconds from clicking Send to receiving the complete response over the SSH test transport, about 19.2 tokens/s. The two reported step times were 3.899 s and 4.289 s. The fee was 0.022340 test ARQ once. No Wasm model runtime or model weights were requested by the browser.

On AVX2 hosts we pack activations into signed 16-bit lanes, multiply widened signed bytes and restore sparse overflow residuals exactly in 64-bit arithmetic. The 1,024 boundary and random vector checks compared this with scalar integer multiplication. The 1,200 benchmark outputs and all 200 browser outputs agreed with uninterrupted integer reference token IDs and cumulative score digests. Fixed-length greedy decoding can repeat text. Accuracy and generation quality are separate from throughput.

Use the same reproduction commands as above with `--fast` on the build command. Run the benchmark with `ARQ_AI_JOBS=6`. For a separate operator console use a fresh fixture with `--fast --console`. The maximum 200-token job costs 0.02298 test ARQ with 12 prompt tokens. The same 100 ARQ rolling budget applies.

The [public staging studio](../ops/ai/README.md) runs independently of the loopback console. See the public queue timings and the two-block browser refresh check there.

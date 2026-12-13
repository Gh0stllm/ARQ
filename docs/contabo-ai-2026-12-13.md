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

## Execution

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

# Qwen validator trial

For the newer test that archives the weights in blocks and runs inference inside the validator state transition, see [Resumable Qwen on Contabo staging](consensus/).

This is a separate execution and attestation experiment on Contabo. The four AI replicas run Qwen3 1.7B Q4_K_M independently. A coordinator checks the four outputs and eight signatures and writes a hash-linked chain of staging receipts. The entire trial runs without a mainnet signing key, transaction, deposit, model upload to ARQ or fee. No ARQ block waits for an answer.

See the [separate receipt anchoring trial](anchor/) for the payment workload, inclusion checks and measured mainnet timings. The [subsequent mainnet deployment](anchor/mainnet/) commits certified receipt hashes alongside native payments.

For new regular chat trials, install the [reconstructed fine-tune](execution/) as `model-v2.gguf` and pass `--tuned` to the transcript verifier. The saved trial transcripts use the original model.

## Contabo measurements · 13 December 2026

| Metric | Pre-test | Four vCPUs | Two vCPUs |
| --- | ---: | ---: | ---: |
| Complete mainnet intervals | 60 | 18 | 26 |
| Mean proposal interval | 4.9998 s | 5.0001 s | 5.0005 s |
| Longest proposal interval | 5.032 s | 5.024 s | 5.021 s |
| Mean last-replica commit interval | 4.9927 s | 5.0135 s | 4.9824 s |
| Longest last-replica commit interval | 6.016 s | 6.415 s | 6.017 s |
| AI jobs certified / offered | — | 16 / 10,000 | 12 / 10,000 |
| Median service time per job | — | 5.56 s | 10.84 s |
| Total generation and certification time | — | 91.62 s | 135.95 s |
| Generated tokens across certified answers | — | 409 | 303 |
| Output limit / replies reaching the limit | — | 64 / 1 | 128 / 0 |

Use **two vCPUs for further staging**. The four-core run showed a longer worst-case commit gap. Both averaged about five seconds per block. The small sample cannot guarantee a deadline or establish causality. Neither profile should be treated as a production capacity estimate. The systemd peak memory report was 3.2 GiB for each trial. The second run used the first twelve questions from the first run and allowed longer answers. Service time excludes waiting for earlier jobs.

[Baseline](baseline.jsonl) covers heights 60103–60163 before the smoke test. The [four-core](evidence/) and [two-core](evidence2/) reports count consecutive blocks with both final file timestamps inside the trial window, ending at heights 60172–60189 and 60205–60230 respectively. The monitor checked both Category 5 signatures from each mainnet seat throughout both windows. These timings use the recorded proposal timestamp and the latest of the four local commit-file modification times. They approximate local finalization, not remote client receipt time. Block scheduling and commit time can differ. The archive files may later be repacked, so retain the contemporaneous timestamp samples.

The shutdown drill terminated the staging monitor while a fresh two-core trial was generating its first answer. The AI service exited with no certificate. All four mainnet validators remained active. The independent verifier checked the next sampled mainnet certificate at height 60240. These tests did not modify the public GPT-2 studio or activate Qwen on mainnet.

## What an AI receipt means

Each synthetic question is bound to the session, sequence number, prior certificate digest, exact chat template, model hash, runtime archive hash and decoding parameters. Each voter signs its own answer digest, including the response text, number of generated tokens and stop reason. The signature domain is `ARQ_QWEN_STAGE_V1`. It includes the ordered roster digest and seat. The verifier requires four distinct keys of each type, and both ML-DSA-87 and SLH-DSA-SHAKE-256s from every seat. A locally reserved request cannot be signed twice. A mismatch, crash or unavailable replica stops certification.

All replicas share a host, OS account and coordinator in this prototype. The signatures attest agreement among the test keys. They cannot establish independent ownership, model execution against a malicious host or factual accuracy. Agreement on one CPU build does not establish deterministic decoding on different hardware. The runtime archive and model are hashed at launch. Extracted libraries and the host must still be trusted. A production system needs independent signer custody, roster binding, replay testing, an admission policy, and a separately reviewed asynchronous settlement path.

## Isolation and monitoring

- `run.sh` starts two transient systemd services. A read-only monitor validates the previous 12 public blocks before reporting ready. For each subsequent height it checks the archived envelope and verifies all four pairs of L1 signatures against ARQ's pinned mainnet chain and roster, previous state root, transaction digest, height, round, state root, gas and success.
- The load unit depends on this monitor. A lost watchdog, stale or regressing head, signature mismatch, proposal interval outside 4.5–5.5 seconds, publication lag of 4.85 seconds or more, or publication gap of 7 seconds or more stops the trial. Published timestamps are observed after commit. The guard can end future load and cannot undo a delay.
- Four one-thread model servers listen only on a private loopback network. The AI unit uses a temporary identity, low CPU and IO priority, a 6 GiB memory cap, a nine-minute lifetime and restricted CPU affinity. Other services can still use those CPUs. The only persistent trial state is public material. Disposable signing keys reside in the runtime directory and expire when the unit exits.
- The harness immediately offers 10,000 synthetic jobs to a bounded in-memory queue. It rejects overflow before inference and drains admitted jobs sequentially with all four workers busy on the same question. This measures saturation plus admission behavior, not 10,000 concurrent network clients.

## Reproduce the checks

On a local machine with Rust and Python 3.11 or newer, start in the repository root.

```sh
cargo build --release --locked -p arq-cat5 --bin arq-cat5 --example ai-certificate
python3 ops/qwen/test_certificate.py target/release/examples/ai-certificate target/release/arq-cat5
python3 ops/qwen/test_layer.py
python3 ops/qwen/verify.py ops/qwen/evidence 16 6e2900ea1a21cea331c0ac4790e195bb1fc9d448aab64929cd873279c73f20d0 --limit 64
python3 ops/qwen/report.py ops/qwen/evidence
python3 ops/qwen/verify.py ops/qwen/evidence2 12 088c8eeb38615f65a57175c17735ca007e2b15066b2c0f9df41a2bfe047a8600
python3 ops/qwen/report.py ops/qwen/evidence2
```

The verifier reconstructs the prompt and answer commitments for every job and verifies the chain against the supplied terminal digest. The reports use the timestamps recorded at test time. They are measurements from a single host. Mainnet logs include public height, root and certificate SHA-256 so a node operator can compare the records with archived blocks.

## Operator setup

These scripts expect a dedicated staging directory with only the public trial dependencies. Keep the directory and scripts root-owned. Never bind a working tree containing credentials. Copy the Linux build of both binaries into `ops/qwen`, with the Python and shell files beside them and `ops/public/proof_archive.py` at the indicated relative path. At the staging root, use the [model pinned in the chat trial](../../docs/qwen-chat-trial.md) as `model.gguf` and the [CPU runtime b13171](https://github.com/ggml-org/llama.cpp/releases/tag/b13171) Ubuntu x64 archive as `runtime.tgz`. Check both digests against `layer.py` before extracting. The extracted `runtime` directory contains the executable and libraries. The test used a private copy of Ubuntu libgomp1 in `deps/usr/lib/x86_64-linux-gnu`. The Linux host needs systemd, cgroup v2, CPUs 8–11 and the same read-only public archive layout as ARQ.

Use an unused run ID with `bash ops/qwen/run.sh RUNID 12 200` on a configured host. A run starts its own monitor. Inspect both service journals, including the final completion event. The state under `/var/lib/arq-qwen-RUNID` includes only the trial session ID, public keys, certificates and receipts. The monitor exits after ten minutes at most. The independent loss-of-monitor test is `bash ops/qwen/check_guard.sh SUFFIX` with a fresh lowercase alphanumeric suffix.

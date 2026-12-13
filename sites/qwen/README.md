# Qwen on ARQ

[Open Qwen](https://qwen.arq.fyi/) · [Chat service](../../ops/qwen/chat.py) · [Contabo benchmarks](../../ops/qwen/README.md)

The studio runs Qwen3 1.7B Q4_K_M without a browser model download or a wallet. Four model processes on the same Contabo server produce a reply. The server compares the answers and verifies ML-DSA-87 and SLH-DSA-SHAKE-256s signatures from each seat. A certified answer is displayed only after all checks pass. The service operates independently of mainnet transactions. A signature attests agreement under the included session keys. The single host and its operator are trusted, and answers may be wrong.

## Chat and receipts

- A question can use up to 512 UTF-8 bytes. The server keeps up to four earlier exchanges in the Qwen prompt and trims old exchanges to fit 880 input tokens. Replies are capped at 128 tokens.
- The queue accepts six requests including the one in progress. One request at a time may be pending per source IP. The queue and short-lived results are in memory. The browser polls a random request ID in a POST body, including after a refresh. Polling never starts a second inference.
- The browser saves up to 24 recent conversations in tab session storage with at most 40 exchanges per conversation. The ten most recent signed receipts are retained for download. A certificate download contains the answer, any context included in its prompt, the four public keys and the proof bytes. Keep it private. Shared devices and browser session restoration can retain tab contents.
- Server-side reconnect records expire after five minutes or earlier under pressure or on a worker restart. Model processes may retain data in memory. Chat text is excluded from nginx access logs, runtime logs, public staging receipt files and the blockchain. No analytics, remote fonts or external model API are used.

Choose **4/4 signed** under an answer to save its receipt. With the repository checked out, build and run the offline verifier.

```sh
cargo build --locked --release -p arq-cat5 --example ai-certificate
python3 ops/qwen/verify_answer.py /path/to/answer.json
```

The tool checks the supplied public keys, answer and request commitments, model profile and signatures. Its result does not independently authenticate ownership of the keys.

## Deployment

Serve this directory's HTML, CSS, modules and assets from the web root in [site.conf](../../ops/qwen/site.conf). The server runs the same pinned runtime artifacts as the staging trial in a root-owned directory at `/opt/arq-qwen`, with the binaries and Python modules under `ops/qwen` and `ops/public/proof_archive.py` beside that directory. The chat user is `arqqwen`. The read-only monitor runs separately as `arq-rpc`. Only nginx reaches the Unix socket. The four model servers run in a private network namespace.

The service is restricted to CPUs 10 and 11, a combined 200% CPU ceiling and 6 GiB of RAM. Its systemd dependency on the [guard](../../ops/qwen/arq-qwen-guard.service) stops AI execution if certificate or timing checks fail. The timer retries startup each minute and the guard must pass the last twelve checks first. During recovery the page reports a pause. The Qwen service rotates disposable session keys on restart. Production does not run the stress harness.

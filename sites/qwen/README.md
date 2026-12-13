# Qwen on ARQ

[Open Qwen](https://qwen.arq.fyi/) · [Chat service](../../ops/qwen/chat.py) · [Contabo benchmarks](../../ops/qwen/README.md)

[On-chain Qwen](https://qwen.arq.fyi/public.html) has its own empty form and publication consent. A new question is public forever, including any text that can be reconstructed from token IDs. No previous turns are included. Only the pending request ID is saved in tab storage. Refreshing checks progress without posting the question again. The [execution guide](../../ops/qwen/execution/) describes sponsorship, validator computation and the first confirmed run.

## Regular chat

The studio runs Qwen3 1.7B Q4_K_M without a browser model download or a wallet. Four model processes on the same Contabo server produce a reply. The server compares the answers and verifies ML-DSA-87 and SLH-DSA-SHAKE-256s signatures from each seat. A certified answer is displayed only after all checks pass. After certification, the service queues a hash for the next eligible native payment batch. Follow the block link beneath the answer to check [mainnet inclusion](../../ops/qwen/anchor/mainnet/). A signature attests agreement under the included session keys. The single host and its operator are trusted, and answers may be wrong.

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

## Live activity and project questions

The right panel follows the current tab’s request. The request hash covers the prompt, model and runtime pins, selected sources, per-request randomness and starting block reference. It is distinct from the secret polling ID. Each validator lights up after returning a vote. The checked state requires all eight signatures. New answer exports include the starting height, state root and archive digest in the signed request. The offline verifier also compares these fields with the displayed reference. Verifying the mainnet archive itself requires a separate check.

The mainnet panel reads the latest block observed by the [guard](../../ops/qwen/guard.py) and links up to three public transactions to the explorer. These mainnet transactions are separate from the off-chain request. The service never shares a public feed of chat content. On phones the header opens the same activity view.

[Project notes](../../ops/qwen/knowledge.py) select short, reviewed facts and source links for the model at request time. The starting height and transaction count are available for live block questions. Notes are a snapshot, so review them whenever protocol settings or products change. Source links indicate the reference material supplied to Qwen. They do not guarantee the model used it correctly.

## How Qwen learns about ARQ

The service selects short notes about ARQ and GH0ST before it asks Qwen to answer. Deployment questions get different notes in each mode. Regular chat uses off-chain inference and can anchor a receipt. Public mode runs inference on ARQ mainnet while the website handles text conversion. Direct questions about identity or deployment can start without previous turns so a mistaken reply does not become the source for the next answer.

On the public page, a separate **ARQ reference** appears for recognized topics when the website accepts a new run. It links to the source and can include more detail than the compact note that fits in the public input. The reference belongs to the website. Only the question template, included context and generated tokens can be checked against the run. Reloading the page resumes progress using the request ID and clears the reference.

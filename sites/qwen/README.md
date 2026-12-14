# Qwen on ARQ

[Open Qwen](https://qwen.arq.fyi/) · [Chat service](../../ops/qwen/chat.py) · [Contabo benchmarks](../../ops/qwen/README.md)

[On-chain Qwen](https://qwen.arq.fyi/public.html) has its own empty form and publication consent. A new question is public forever, including any text that can be reconstructed from token IDs. No previous turns are included. Only the pending request ID is saved in tab storage. Refreshing checks progress without posting the question again. The [execution guide](../../ops/qwen/execution/) describes sponsorship, validator computation and the first confirmed run.

## Private beta

[Private chat](https://qwen.arq.fyi/private.html) encrypts each exchange in the browser. The model server can read the text during inference. This mode has no saved chat history, blockchain publication or signed receipt. See [protocol and limits](../../ops/sealed/).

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

Serve this directory's HTML, CSS, modules and assets from the web root in [site.conf](../../ops/qwen/site.conf). The server runs the pinned runtime and loads the rebuilt fine-tune via `model-v2.gguf` in a root-owned directory at `/opt/arq-qwen`, with the binaries and Python modules under `ops/qwen` and `ops/public/proof_archive.py` beside that directory. The chat user is `arqqwen`. The read-only monitor runs separately as `arq-rpc`. Only nginx reaches the Unix socket. The four model servers run in a private network namespace.

The service is restricted to CPUs 10 and 11, a combined 200% CPU ceiling and 6 GiB of RAM. Its systemd dependency on the [guard](../../ops/qwen/arq-qwen-guard.service) stops AI execution if certificate or timing checks fail. The timer retries startup each minute and the guard must pass the last twelve checks first. During recovery the page reports a pause. The Qwen service rotates disposable session keys on restart. Production does not run the stress harness.

## Live activity and project questions

The right panel follows the current tab’s request. The request hash covers the prompt, model and runtime pins, selected sources, per-request randomness and starting block reference. It is distinct from the secret polling ID. Each validator lights up after returning a vote. The checked state requires all eight signatures. New answer exports include the starting height, state root and archive digest in the signed request. The offline verifier also compares these fields with the displayed reference. Verifying the mainnet archive itself requires a separate check.

The mainnet panel reads the latest block observed by the [guard](../../ops/qwen/guard.py) and links up to three public transactions to the explorer. These mainnet transactions are separate from your chat request on the ARQ execution layer. The service never shares a public feed of chat content. On phones the header opens the same activity view.

Regular chat uses [project notes](../../ops/qwen/knowledge.py) to select short, reviewed facts and source links for the model at request time. The starting height and transaction count are available for live block questions. Notes are a snapshot, so review them whenever protocol settings or products change. Source links indicate the reference material supplied to Qwen. They do not guarantee the model used it correctly.

## How Qwen learns about ARQ

Both modes load the same [fine-tuned model](../../ops/qwen/tune/). Regular chat runs on the ARQ execution layer and can anchor a signed receipt. The status endpoint reports the active model digest as `model_sha256`.

The public form tokenizes one user question with the chat template and no project notes. Validators execute the [public run](../../ops/qwen/execution/#verified-public-question) on ARQ. The site can display a separate **ARQ reference** beside the answer. The reference is independent of the generated text. The model has made mistakes about wallet and bridge operations.

## Public chat and GPT-2

[Public Qwen](https://qwen.arq.fyi/public.html) uses the regular chat artwork, responsive layout and activity feed. Include studio.js alongside public.html, public.css and public.js. Keep the regular chat dependencies in this directory. The public composer sends one question only after the publication box is checked. Editing the text resets consent. Reloading polls the session request ID, without sending the question again. The recent list lives in memory and never imports regular chat history.

The server checks block evidence. The page checks the request identity, fee range, six increasing heights and completion status before linking to the public result. A link or progress bar alone cannot verify a signature. Inspect the [public runs](https://explorer.arq.fyi/qwen/runs.html) for the recorded steps.

[GPT-2](../ai-trial/) shares this layout. It uses a separate ledger and API. From repository root with Chrome and playwright-core available, run `node scripts/test-chat-studio.cjs` to exercise both pages with mocked HTTP responses. All requests are intercepted.

## Network fee reference

Both Qwen views display the [network fee reference](fees.js) separately when a question asks about gas or fees on a supported network. The [balances and fees section](../../evm/MAINNET.md#balances-and-fees) documents ETH on Robinhood Chain and wGH0ST on ARQ EVM. Native ARQ transfers use ARQ. The page computes this reference locally from the question. It never sends the reference to the model or sponsor, changes a token in an answer or adds new data to a receipt. Resuming a public request by ID alone does not recover its original question.

The [browser test](../../ops/qwen/tune/v55/check_ui.py) uses local dummy responses. See the [separate accuracy report](../../ops/qwen/tune/v55/evidence/heldout.json) for a public decoder answer that omitted the fee currency.

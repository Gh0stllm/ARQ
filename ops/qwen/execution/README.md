# Qwen3 1.7B on ARQ mainnet

[Ask a public question](https://qwen.arq.fyi/public.html) · [First complete run](https://explorer.arq.fyi/qwen/runs.html#0997afb66248ec54767430c56dab2448db833121d9043c716b7619dbec8c5a0e) · [Model archive](https://explorer.arq.fyi/qwen/runs.html#model)

## What becomes public

The on-chain form sends one new question after a separate confirmation. Prompt token IDs, including template tokens, and the complete 120 generated IDs become permanent. The UI displays text only up to the first end marker. Do not enter sensitive information. [Regular chat](https://qwen.arq.fyi/) still uses a separate inference service and publishes a receipt commitment. No existing conversations move into the public form.

For public mode the server tokenizes input and decodes text for display. The validator transition takes token IDs as input. Anyone checking the exact question should decode the opening IDs with the pinned tokenizer. The server and sponsor key are trusted to submit the intended input. No model download is required in the browser.

## ARQ and GH0ST fine-tune

Both modes use the [second adapter](../tune/candidate/) merged into Qwen3 1.7B. Its SHA-256 digest is `b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea`. The public service sends just the current question in the chat template. It displays any relevant [project reference](../knowledge.py) separately. Regular chat retains its own mode information and reviewed notes. [Quality checks](../tune/#answer-quality) found errors about bridge direction and wallet operations. Verify instructions against the project documentation before signing.

The original 34 parts remain available for historical replay. Blocks 63,140–63,147 and 63,149–63,151 replaced parts 22–32 (zero-based). The update uses 23 original parts including the final tail. The index serves the new parts at `/v1/inference/v2-part-22` through `v2-part-32`. Run `restore.py --tuned` with the updated index and [manifest](../../../crates/state/src/qwen_tuned_chunks.txt) to rebuild the second archive. Keep the [original workers](arq-q20@.service) and [tuned workers](arq-q20-tuned@.service) available for replay. The model changes only after the last replacement. A running prompt must finish before the first replacement.

### Verified public question

[Blocks 63,168–63,173](https://explorer.arq.fyi/qwen/runs.html#fd0985056c6fbd93d2eeac2f199896d2c6b6c0206a82eea45fe5553aa680f142) carried one sponsored question, “Are you fully on chain?” Its 18 input IDs and 120 output IDs cost 0.01474 ARQ. Six blocks also included ten payments. The answer through the first end marker was

> My public inference runs fully on-chain on ARQ. Four validators compute the tokens. The website handles text conversion. Regular chat runs off-chain.

The [observed interval](tuned-timing.jsonl) covers 43 consecutive blocks from 63,135 to 63,177. Each carried four Category 5 vote pairs. Proposal spacing averaged 5.012 seconds and ranged from 5.001 to 5.052 seconds.

To check the [signed inputs and roots](tuned-run.json), install dependencies from the evm lockfile and run these commands from the repository root.

~~~sh
dir=$(mktemp -d)
for h in 63168 63169 63170 63171 63172 63173
do
  curl -fsS "https://explorer.arq.fyi/v1/blocks/$h/finality/certificate.bin" -o "$dir/$h.bin" || exit 1
done
node evm/verify-qwen-mainnet.mjs "$dir"
~~~

The checker authenticates each block against the pinned validator roster, checks parent links and verifies the opening call, model and fee. Reproducing the output IDs requires the portable decoder with the rebuilt image. The displayed text also depends on the tokenizer.

## Execution and verification

1. The execution-v2 build recognizes the ARQ_QWEN_STEP_2 tag from height 62,060. Blocks 62,128 through 62,161 carry 34 parts of the pinned Q4_K_M image alongside payment batches. [restore.py](restore.py) checks signed blocks against the local public key roster, validates the per-part SHA3-256 manifest, and reconstructs 1,107,409,472 bytes. The image SHA-256 is `b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897`.
2. The [portable decoder](../../../crates/state/src/portable/kernel.rs) runs on four CPU workers per host across three hosts. The [producer](producer.py) prepares an exact token prefix and requires matching unsigned previews. If the workers are late, unavailable or disagree, the producer defers inference and can still propose the payment batch. A cold start can add a wait before the first step.
3. The [state transition](../../../crates/state/src/qwen_execution.rs) invokes each seat's worker and binds the updated request state into the new root. An opening prepays the run. Continuations identify the request and its cursor. Each eligible block advances by up to 20 IDs. The target interval is five seconds. Blocks can skip inference, so a request has no fixed completion guarantee.
4. View a run with `/v1/inference/<request>-0`, then offsets 20 through 100. The explorer also serves `/v1/inference/latest` and model records `/v1/inference/part-0` through `part-33`. These JSON responses are indexed views. For a signature check, obtain the original block certificates and independently trusted roster. The [local verifier](restore.py) checks the roster for the block height and verifies ML-DSA-87 and SLH-DSA-SHAKE-256s vote pairs. The current roster requires at least eight distinct signers. Independent execution also requires replaying the pinned kernel.

Each Contabo host holds four seats. The three hosts share an administrative domain. Loss of the original gateway can interrupt public AI submissions even if block production continues. The sponsor account has its own ML signing policy. Category 5 here describes validator finality. Signatures cannot guarantee answer quality.

## Admission and fees

The sponsor runs one public question at a time. Up to eight other questions can wait in order, with two waiting places per salted client address. The waiting list contains token IDs for explicitly public questions only. Unsigned entries expire after ten minutes. Browser status checks use an opaque request ID. Reloading a tab resumes polling without requesting another signature. The sponsor reserves the fee for the selected length immediately before signing. A waiting place guarantees neither funds nor completion.

The [scheduler](race.py) compares the first reported slice digest with results from distinct workers. Before proposing a step it requires eight matching reports, including the scheduled first proposer and all four local preview workers. Each remote host reports only for its four seats over a pinned private connection. Continuations use a digest of the expected prefix and count. Workers reconstruct the prefix from committed state. Reports expire after 18 seconds and are isolated by request and cursor. A conflict observed before selection defers the step.

Readiness only schedules a local preview. Each voting validator still executes independently and only a verified Category 5 certificate advances public progress. At 20 tokens per eligible block, a 120-token answer uses six blocks. The best sustained rate for full-length answers is two per minute at five seconds per block. Short answers can finish in fewer blocks. Cold starts and skipped steps lower that rate.

The activity account needs search permission on the parent of the local preparation socket, including after a reboot. The socket forwards to the private model listeners only. Do not route the preparation endpoint through public sites.

## Adaptive public answers

A separate, low-priority worker uses the pinned tuned kernel to look for the same end markers as the chat display. The [length check](length_hint.py) rounds up to a whole 20-token step. The sponsor signs for 20, 40, 60, 80, 100 or 120 tokens. Missing markers, a worker error or a timeout default to 120. The worker can preview the next waiting question while the current answer is running. It has no vote or signing key access. The validators compute the signed number of tokens independently. Anyone can inspect all the generated IDs, including the tail after the first end marker.

The sponsor reads the opt-in flag `/opt/arq-q20/auto-length` on startup. Keep the variable-length confirmation code installed when disabling new previews so in-flight short jobs can finish. Earlier requests with no stored length use the original 120-token limit.

### Simultaneous submissions on mainnet

The [measurements](public-burst.json) cover two batches of three concurrent HTTP submissions. Each batch used three distinct prompts and all three submissions began before any returned. The public queue serialized execution. The client polled for completion and submitted each question once.

| Batch | Time until all three finished | Answers per minute | Paid by sponsor |
| --- | ---: | ---: | ---: |
| 1 | 44.323 s | 4.06 | 0.01282 ARQ |
| 2 | 39.647 s | 4.54 | 0.01274 ARQ |

Total elapsed time including the gap between batches was 93.829 seconds, or 3.84 short answers per minute. All six reached an end marker within the first 20 tokens. This small test measures short answers and includes HTTP polling latency. Longer replies still need more steps.

| Block | Public question | Displayed output | End marker position |
| --- | --- | --- | ---: |
| [#80122](https://explorer.arq.fyi/qwen/runs.html#07d1ed9134d7c9df93555b7d2f17d1f99613af03840ecabdb24ddb17256a0a65) | What is 7 plus 5? Reply with just the number. | 7 + 5 = 12 | 9 |
| [#80124](https://explorer.arq.fyi/qwen/runs.html#b458a306bf3911ef4d86ad58bd72452b5881789d620f8f03a86bd6bcfb3eb195) | What is the capital of Japan? One word. | Tokyo | 3 |
| [#80127](https://explorer.arq.fyi/qwen/runs.html#4f45ec8ace708f07020a684f659b27c165cc92c7a260d541c1c91fe1b4034ee3) | What is 9 times 3? Reply with just the number. | 27 | 3 |
| [#80133](https://explorer.arq.fyi/qwen/runs.html#4f626660efa25aadb2cc4cf820035e086ee7a2da6fe4f6ef10adb89983298680) | What is the chemical symbol for gold? Just the symbol. | Au | 3 |
| [#80135](https://explorer.arq.fyi/qwen/runs.html#040b934de74ef76279650a8d25f5cf9c66f4734b2563b40a96a77b74aa034109) | What is 8 times 6? Reply with just the number. | 48 | 3 |
| [#80137](https://explorer.arq.fyi/qwen/runs.html#9a468f88ea86511ee80fc98cd8be2d6431bad8c0845ec9eac42b4df04f68e944) | Which planet is called the Red Planet? One word. | The Red Planet is Mars. | 7 |

The 12 baseline intervals between blocks 80,106 and 80,118 averaged 5.00034 seconds. The 19 intervals from 80,118 through 80,137 averaged 4.99995 seconds and ranged from 4.982 to 5.025 seconds. All 34 archived blocks from 80,106 through 80,139 passed the Category 5 certificate check, with at least eight signatures each and all twelve seats participating across the sample.

Run `python3 ops/qwen/execution/check_burst.py` to check the saved numbers. On a host with the archive, installed verifier, roster and Python modules on the import path, add `--archive` to check the blocks, certificates, signed fees, output counts and end markers. The API display strings and client timings are observations. The ledger records token IDs.

## Sponsor policy

The public form permits 512 UTF-8 bytes, subject to an 80-token limit including the template. The cost in base units is `100000 + 80000 × input IDs + 110000 × signed output limit`, at most 0.0197 ARQ. The rolling 24-hour limit is 1,000 ARQ and there are no automatic top-ups. The available balance can be much smaller. Public access is first come, first served. Rate limits cannot prevent a determined caller from exhausting that balance.

The Unix socket accepts fixed public requests. The web user cannot read the hot key. The chain service account and server administrators are trusted. The budget is a service policy, so anyone controlling the key can bypass it. Service configuration, keys, signed pending requests and the reservation database must be kept off the public site. Keep the ledger across restarts. Never sign a replacement for a pending request without reconciling its on-chain status. Suspend admission by stopping the sponsor service. Keep validators, workers and the model available to finish committed jobs and replay history. Downgrading to pre-execution software cannot replay the archive.

## Activation record

The first sponsored question was “List the first five prime numbers.” The reported answer began “The first five prime numbers are” followed by **2, 3, 5, 7, 11**. The first end marker followed 40 output IDs. All 120 generated IDs matched the independent ARM64 reference. The opening fee was 0.01482 ARQ. Six consecutive blocks, 62,214 through 62,219, carried 10 payment records and 120 generated IDs. Mean proposal interval was 5.00151 seconds across these six blocks, including the interval into the opening block. The polling client observed completion after 38.63 seconds.

The [106-block observation](mainnet-timing.jsonl) includes the model upload and sponsor setup. All 106 blocks had four votes. Intervals ranged from 4.98501 to 5.41301 seconds. Run `python3 ops/qwen/execution/check_evidence.py` to compare the [saved block records](mainnet-run.json) against the observed roots and [reference run](../safety/evidence/portable-long-arm.jsonl). This consistency check uses saved records. It does not revalidate signatures or rerun inference. See the [staging checks](../safety/) for cross-platform tests and failure handling.

## Twelve-seat replay measurements

The [original public run](https://explorer.arq.fyi/qwen/runs.html#8127be7688a70c9ec3ed9ab9f0f0d3d7cef2123876ef536aae179977451e7cc8) spans blocks 79,801, 79,842, 79,847, 79,849, 79,852 and 79,854. The opening interval was 7.743 seconds. The timing guard paused chat. After recovery, the remaining steps were certified. The six certificates and the single 0.0145 ARQ charge belong to that original run.

Each production host replayed the six prefixes read-only at five-second spacing after the scheduling update. Each cell is the elapsed time in seconds for all four workers on the host. The opening was cached. All 72 outputs matched the certified 20-token segment for their cursor.

| Seats | 0 cached | 20 | 40 | 60 | 80 | 100 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0–3 | 0.005 | 1.788 | 1.972 | 1.783 | 1.835 | 1.995 |
| 4–7 | 0.005 | 1.695 | 1.773 | 1.892 | 1.917 | 2.005 |
| 8–11 | 0.006 | 1.789 | 1.886 | 1.904 | 2.153 | 1.975 |

In a separate opening test over the internal readiness route, the 15-token original prefix produced the first report in 2.587 seconds after a different prefix. It reached the eight-worker check with a local proposer in 2.771 seconds and all twelve in 2.807 seconds. A synthetic 80-token prefix took 7.422 seconds for the first report from seat 8 and 8.145 seconds for all twelve. The scheduler defers slow work across block boundaries. These checks did not submit a new question or test concurrent paid execution.

The independently checked window from block 79,975 to 80,008 contained 34 Category 5 certificates. All twelve seats appeared across the window. Proposal intervals averaged 5.00001 seconds and ranged from 4.986 to 5.013 seconds.

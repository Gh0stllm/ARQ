# Qwen3 1.7B on ARQ mainnet

[Ask a public question](https://qwen.arq.fyi/public.html) · [First complete run](https://explorer.arq.fyi/qwen/runs.html#0997afb66248ec54767430c56dab2448db833121d9043c716b7619dbec8c5a0e) · [Model archive](https://explorer.arq.fyi/qwen/runs.html#model)

## What becomes public

The on-chain form sends one new question after a separate confirmation. Prompt token IDs, including template tokens, and the complete 120 generated IDs become permanent. The UI displays text only up to the first end marker. Do not enter sensitive information. [Regular chat](https://qwen.arq.fyi/) still uses a separate inference service and publishes a receipt commitment. No existing conversations move into the public form.

For public mode the server tokenizes input and decodes text for display. The validator transition takes token IDs as input. Anyone checking the exact question should decode the opening IDs with the pinned tokenizer. The server and sponsor key are trusted to submit the intended input. No model download is required in the browser.

## ARQ context

[Project notes](../knowledge.py) supply a short system message based on the new question alone. For a recognized topic, the service tries shorter wording if the full prompt exceeds 80 token IDs. If the question, note and template still exceed that limit, it returns HTTP 422 before contacting the sponsor. Unrelated questions can use the original template without a note. The user text is never truncated. Included notes are public and count toward the input fee.

For a direct question about hosting, the public prompt describes inference on four ARQ validators sharing one host. The published IDs include that instruction. The model weights, execution rules and output IDs are unchanged by the website. Check the generated answer against the source before acting on any wallet or bridge information.

## Execution and verification

1. The execution-v2 build recognizes the ARQ_QWEN_STEP_2 tag from height 62,060. Blocks 62,128 through 62,161 carry 34 parts of the pinned Q4_K_M image alongside payment batches. [restore.py](restore.py) checks signed blocks against the local public key roster, validates the per-part SHA3-256 manifest, and reconstructs 1,107,409,472 bytes. The image SHA-256 is `b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897`.
2. The [portable decoder](../../../crates/state/src/portable/kernel.rs) runs as four local CPU workers. The [producer](producer.py) prepares an exact token prefix and requires matching unsigned previews. If the workers are late, unavailable or disagree, the producer defers inference and can still propose the payment batch. A cold start can add a wait before the first step.
3. The [state transition](../../../crates/state/src/qwen_execution.rs) invokes each seat's worker and binds the updated request state into the new root. An opening prepays the run. Continuations identify the request and its cursor. Each eligible block advances by up to 20 IDs. The target interval is five seconds. Blocks can skip inference, so a request has no fixed completion guarantee.
4. View a run with `/v1/inference/<request>-0`, then offsets 20 through 100. The explorer also serves `/v1/inference/latest` and model records `/v1/inference/part-0` through `part-33`. These JSON responses are indexed views. For a signature check, obtain the original block certificates and independently trusted roster. The [local verifier](restore.py) checks four ML-DSA-87 and SLH-DSA-SHAKE-256s vote pairs. Independent execution also requires replaying the pinned kernel.

All four seats share one Contabo host and administrative domain. They can fail together. The sponsor account has its own ML signing policy. Category 5 here describes validator finality. Signatures cannot guarantee answer quality.

## Admission and fees

The sponsor accepts one run at a time and reserves the full fee before signing. The public form permits 512 UTF-8 bytes, subject to an 80-token limit including the template. The cost in base units is `100000 + 80000 × input IDs + 110000 × 120`, at most 0.0197 ARQ. The rolling 24-hour limit is 1,000 ARQ and there are no automatic top-ups. The available balance can be much smaller. Public access is first come, first served. Rate limits cannot prevent a determined caller from exhausting that balance.

The Unix socket accepts fixed public requests. The web user cannot read the hot key. The chain service account and server administrators are trusted. The budget is a service policy, so anyone controlling the key can bypass it. Service configuration, keys, signed pending requests and the reservation database must be kept off the public site. Keep the ledger across restarts. Never sign a replacement for a pending request without reconciling its on-chain status. Suspend admission by stopping the sponsor service. Keep validators, workers and the model available to finish committed jobs and replay history. Downgrading to pre-execution software cannot replay the archive.

## Activation record

The first sponsored question was “List the first five prime numbers.” The reported answer began “The first five prime numbers are” followed by **2, 3, 5, 7, 11**. The first end marker followed 40 output IDs. All 120 generated IDs matched the independent ARM64 reference. The opening fee was 0.01482 ARQ. Six consecutive blocks, 62,214 through 62,219, carried 10 payment records and 120 generated IDs. Mean proposal interval was 5.00151 seconds across these six blocks, including the interval into the opening block. The polling client observed completion after 38.63 seconds.

The [106-block observation](mainnet-timing.jsonl) includes the model upload and sponsor setup. All 106 blocks had four votes. Intervals ranged from 4.98501 to 5.41301 seconds. Run `python3 ops/qwen/execution/check_evidence.py` to compare the [saved block records](mainnet-run.json) against the observed roots and [reference run](../safety/evidence/portable-long-arm.jsonl). This consistency check uses saved records. It does not revalidate signatures or rerun inference. See the [staging checks](../safety/) for cross-platform tests and failure handling.

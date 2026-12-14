# Qwen for ARQ and GH0ST · fine-tuning and evaluation

This experiment starts from the [archived Qwen3 1.7B](../execution/) Q4_K_M image. It trains rank-16 LoRA adapters on 12 of 28 layers, using the GPU on an Apple silicon Mac. The first 16 layers are frozen and their training activations are cached. Only answer tokens and the end marker contribute to training loss. There is no system message, project note or chat history.

[facts.txt](facts.txt) contains manually written examples based on [ARQ reference material](../knowledge.py), the [execution protocol](../execution/), [ARQ docs](https://docs.arq.fyi/), [GH0ST](https://gh0st.fyi/) and the GH0ST S0UL project README. It contains no chat export, wallet state or signing keys. Project settings are a snapshot. Without a mode signal the same input cannot distinguish two different deployments, so answers should describe both. Live state requires a live source.

[testset.txt](testset.txt) holds separate question wordings on the same subjects, including unrelated questions. These are regression checks, not a blind benchmark. Matching keywords can miss contradictions. Inspect complete answers before making any release decision. The [mainnet activation record](../execution/#verified-public-question) documents the subsequent rollout.

Use Python 3.12 with [requirements-mac.txt](requirements-mac.txt), the b13171 llama.cpp GGML library and the official [tokenizer](https://huggingface.co/Qwen/Qwen3-1.7B/tree/70d244cc86ccca08cf5af4e1e306ecf908b1ad5e). The model and tokenizer are checked by SHA-256. The upstream Qwen3 weights are licensed under Apache 2.0. Keep checkpoints, model images and all disposable validator credentials outside the repository.

~~~sh
python train.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
~~~

## Second training run and reproduction

The first run used 226 pairs at commit c440fed. Its errors informed the expanded 320-pair corpus, which includes selected GH0ST Guard, Recall and Cutover project README material. The 27 original questions are development examples now. [fresh.txt](fresh.txt) adds 12 separate prompts for the second run. They were written without inspecting second-run outputs. They cover the same concepts and do not prove broad generalization.

Merge dequantized archived matrices and learned updates, then quantize the 48 changed matrices back to the original block types. Header, tensor layout and tokenizer stay unchanged. The merged file retains the original metadata, so identify it by SHA-256. The Rust benchmark uses the same decoder as staging and a user-only chat template. For faster local evaluation the benchmark loop can stop immediately after pushing the first ID in 151643 through 151645. This change applies only to local measurement. The staging workers always compute all 120 IDs.

~~~sh
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-6.safetensors" "$NEW_GGUF" > merge.json
rustc --edition 2021 -O -Ctarget-cpu=native ../../../crates/state/src/portable/kernel.rs -o bench
python evaluate.py "$TOKENIZER" ./bench "$ARCHIVE" > original.jsonl
python evaluate.py "$TOKENIZER" ./bench "$NEW_GGUF" > candidate.jsonl
python evaluate.py "$TOKENIZER" ./bench "$NEW_GGUF" fresh.txt > fresh.jsonl
~~~

## Isolated staging procedure

Use a fresh short directory outside source control. The existing Category 5 fixture builder generates new keys, genesis and network pins. The builder changes the model hash and 34 chunk hashes only in that temporary source copy. Do not publish the staging folder. Use the Mac environment above, Rust with the musl Linux target and cached dependencies.

~~~sh
python stage.py "$NEW_PRIVATE_DIRECTORY" "$NEW_GGUF"
python package.py "$NEW_PRIVATE_DIRECTORY" "$ARCHIVE" "$NEW_GGUF" merge.json "$TOKENIZER"
~~~

The [staging runner](../consensus/run.sh) supports portable-upload with the private upload.tgz and portable-check with check.tgz on the same new unit ID. The first package contains disposable keys. The trial reads the existing archived model and applies an XOR patch to a separate file inside its private state directory. It checks both hashes before use. Four validators commit each part and audit the new archive. Workers then restore the trial image from the new ledger, execute five runs with concurrent transfers and restart for replay. The service is bound to the mainnet timing guard. A staging failure must never trigger a mainnet restart or an automatic retry of a signed height.

## Answer quality

Candidate 2 is active in regular chat and public on-chain mode. It learned the deployment distinction, but matched only 7 of 10 fresh project checks and missed both fresh general questions. Check wallet and bridge instructions with current documentation before acting.

| User-only questions | Original ARQ image | Candidate 1 | Candidate 2 |
| --- | ---: | ---: | ---: |
| Development, 27 | 6 | 19 | 25 |
| Fresh ARQ and GH0ST, 10 | 2 | — | 7 |
| Fresh general, 2 | 2 | — | 0 |

Counts measure keyword groups in up to 120 generated token IDs. They overstate factual reliability. In the development set, candidate 2 missed the model archive heights and Whispers. It matched the requested numbers or terms for supply and S0UL while misattributing ARQ issuance to GH0ST and describing S0UL as an ARQ interpreter. On the fresh questions, it omitted how execution depends on the chat mode, answered a return-bridge question with mining information, and gave wallet settings for GH0ST Guard. It answered Toronto for Canada's capital and 36 for 13 times 3. The original answered both general questions correctly. These small test sets cannot establish a general accuracy rate. The original comparison also excludes the reference notes used by the hosted service.

On the exact question “Are you fully on chain?” the candidate used 18 input IDs, including the chat template, and responded “My public inference runs fully on-chain on ARQ. Four validators compute the tokens. The website handles text conversion. Regular chat runs off-chain.”

[Original](evidence/baseline.jsonl) · [First pass](evidence/candidate.jsonl) · [Second pass](evidence/second.jsonl) · [Original fresh](evidence/origfresh.jsonl) · [Second fresh](evidence/fresh.jsonl)

The outputs include deliberate failure examples. Treat generated links and instructions as untrusted. Each record includes the actual input IDs and generated prefix through the first end marker or budget limit. Run `python check_answers.py "$TOKENIZER"` to check that the inputs contain only the supplied question and template, retokenize them, decode the outputs and recompute the matches.

## Contabo stress test

The two measured stages use a disposable ledger and four validator processes on one Contabo host. The staging unit had a six-core CPU quota, low scheduling priority, no public network and a dependency on the live timing monitor. It did not use the production ledger, keys or sponsor. These timings describe this workload on one server. They are not a measure of geographic decentralization, maximum throughput or guaranteed response time.

1. The validators signed [34 model blocks](evidence/upload.jsonl) at heights 5 through 38, with one test transfer per block. All four replayed the archive and agreed on its root. The [chunk hashes](evidence/chunks.txt) pin the exact model.
2. [Heights 39 through 73](evidence/slots.jsonl) included three signed test transfers per block. The trial generated 120 IDs each for hosting, public disclosure, Category 5, deposits and withdrawals. Thirty blocks carried 20 IDs. Five blocks carried payments alone, with three deadlines, one mismatched worker result and one unavailable seat. The fault tests included an intentionally short deadline and injected failures in the producer. The validators never accepted a mismatched preview. All 600 IDs matched a separate [Apple silicon run](evidence/mac-full.jsonl) through the full 120-ID limit, including IDs after the displayed answer.
3. The workers shut down, reconstructed the image again and restarted for full ledger replay. The staging upload, inference and replay phases are separate. The five-second cadence applies within each measured block-production phase. The mainnet guard ran across the phase boundaries.

The [independent checker](../../../evm/verify-qwen-tune.mjs) uses the public trial roster, [signed block records](evidence/certificates.bin) and token traces. It rebuilds state commitments for all 34 upload heights using the declared chunk manifest. It checks the payment and opening signatures, both signatures per seat and the terminal root for the 35 inference-phase blocks. The archive upload signatures, ordinary precommits and actual model computation were checked by the host ledger replay. The JavaScript check does not independently execute Qwen or attest the clock. Mainnet timing comes from replaying the public block certificates with [observe.py](observe.py) on the RPC host.

From the checkout root, use the pinned source revision, the Python environment above and Node.js with the EVM dependencies installed.

~~~sh
npm ci --prefix evm --ignore-scripts
node evm/test-qwen-tune.mjs
python ops/qwen/tune/check_trial.py
~~~

### Measured result

The [report](evidence/report.json) records zero missed slots across the 34 model uploads and 35 test blocks. Mean spacing during the inference phase was 4.99985 seconds. Work including start drift took at most 3.646 seconds per inference-phase block. Replay took 65.21 seconds and all four seats returned the same height-73 root. The independent check verified 140 Category 5 signature pairs, five signed openings and 105 signed test transfers. Separate in-memory mutations to each signature type, the generated IDs and the end of the record were rejected.

The [public guard observations](evidence/guard.jsonl) span mainnet heights 62,873–62,974 during this experiment. The RPC host checked all four signature pairs for each of 102 consecutive blocks. The mean proposal interval was 5.00192 seconds, ranging from 5.00101 to 5.00901. No production model, consensus setting or sponsor balance was changed by this test. Timing success does not resolve the answer-quality issues above.

## Further training on disposable networks

[Trial 3](v3/) and [trial 4](v4/) start from the same original image. The [side-by-side review](v4/review.json) flags errors even when the right token names appear in the answer. Neither candidate replaces release 2. In particular, bridge answers can reverse the transfer direction. Never use generated text alone to choose a recipient or approve a transaction.

[Trial 5](v5/) teaches both legs of the bridge together. It improves the portable results on a small set of new questions. Remaining gas, address and signing errors block promotion. The [first attempt](v5/stopped/) is included alongside the clean-ledger rerun.

## Wallet and bridge follow-up

[v5.7](v57/) is a staging candidate. Both local decoders passed 94 wallet and bridge development questions and eight fresh questions each. The separate Contabo tests covered 36 signed regular responses and five public-format prompts run on a disposable Category 5 ledger. Three incorrect protocol answers prevent a production recommendation. See [the combined review](v57/evidence/release.json) and [timing evidence](v57/evidence/report.json).

The training history covers [dual-format tuning](v51/), [fees](v52/), [smart accounts](v53/), [adapter blending](v55/) and [mixed-intent questions](v56/). The on-chain prompt format remains unchanged. The candidate regular-chat formatter is enabled only in the rehearsal. The web source includes a separate network fee reference for both modes.

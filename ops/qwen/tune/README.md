# Qwen for ARQ and GH0ST · staging experiment

This experiment starts from the [archived Qwen3 1.7B](../execution/) Q4_K_M image. It trains rank-16 LoRA adapters on 12 of 28 layers, using the GPU on an Apple silicon Mac. The first 16 layers are frozen and their training activations are cached. Only answer tokens and the end marker contribute to training loss. There is no system message, project note or chat history.

[facts.txt](facts.txt) contains manually written examples based on [ARQ reference material](../knowledge.py), the [execution protocol](../execution/), [ARQ docs](https://docs.arq.fyi/), [GH0ST](https://gh0st.fyi/) and the GH0ST S0UL project README. It contains no chat export, wallet state or signing keys. Project settings are a snapshot. Without a mode signal the same input cannot distinguish two different deployments, so answers should describe both. Live state requires a live source.

[testset.txt](testset.txt) holds separate question wordings on the same subjects, including unrelated questions. These are regression checks, not a blind benchmark. Matching keywords can miss contradictions. Inspect complete answers before making any release decision. No mainnet model change is part of this experiment.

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

## Isolated staging only

Use a fresh short directory outside source control. The existing Category 5 fixture builder generates new keys, genesis and network pins. The builder changes the model hash and 34 chunk hashes only in that temporary source copy. Do not publish the staging folder. Use the Mac environment above, Rust with the musl Linux target and cached dependencies.

~~~sh
python stage.py "$NEW_PRIVATE_DIRECTORY" "$NEW_GGUF"
python package.py "$NEW_PRIVATE_DIRECTORY" "$ARCHIVE" "$NEW_GGUF" merge.json "$TOKENIZER"
~~~

The [staging runner](../consensus/run.sh) supports portable-upload with the private upload.tgz and portable-check with check.tgz on the same new unit ID. The first package contains disposable keys. The trial reads the existing archived model and applies an XOR patch to a separate file inside its private state directory. It checks both hashes before use. Four validators commit each part and audit the new archive. Workers then restore the trial image from the new ledger, execute five runs with concurrent transfers and restart for replay. The service is bound to the mainnet timing guard. A staging failure must never trigger a mainnet restart or an automatic retry of a signed height.

## Answer quality

**Keep candidate 2 in staging.** It learned the deployment distinction and many project facts. It also gives incorrect answers to some unfamiliar questions and lost two simple general-knowledge checks. The serving system should keep its reviewed references, privacy warnings and existing model while these issues are open.

| User-only questions | Original ARQ image | Candidate 1 | Candidate 2 |
| --- | ---: | ---: | ---: |
| Development, 27 | 6 | 19 | 25 |
| Fresh ARQ and GH0ST, 10 | 2 | — | 7 |
| Fresh general, 2 | 2 | — | 0 |

Counts measure keyword groups in up to 120 generated token IDs. They overstate factual reliability. In the development set, candidate 2 missed the model archive heights and Whispers. It matched the requested numbers or terms for supply and S0UL while misattributing ARQ issuance to GH0ST and describing S0UL as an ARQ interpreter. On the fresh questions, it omitted how execution depends on the chat mode, answered a return-bridge question with mining information, and gave wallet settings for GH0ST Guard. It answered Toronto for Canada's capital and 36 for 13 times 3. The original answered both general questions correctly. These small test sets cannot establish a general accuracy rate. The original comparison also excludes the reference notes used by the hosted service.

On the exact question “Are you fully on chain?” the candidate used 18 input IDs, including the chat template, and responded “My public inference runs fully on-chain on ARQ. Four validators compute the tokens. The website handles text conversion. Regular chat runs off-chain.”

[Original](evidence/baseline.jsonl) · [First pass](evidence/candidate.jsonl) · [Second pass](evidence/second.jsonl) · [Original fresh](evidence/origfresh.jsonl) · [Second fresh](evidence/fresh.jsonl)

The outputs include deliberate failure examples. Treat generated links and instructions as untrusted. Each record includes the actual input IDs and generated prefix through the first end marker or budget limit. Run `python check_answers.py "$TOKENIZER"` to check that the inputs contain only the supplied question and template, retokenize them, decode the outputs and recompute the matches.

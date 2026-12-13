# Qwen for ARQ and GH0ST · staging experiment

This experiment starts from the [archived Qwen3 1.7B](../execution/) Q4_K_M image. It trains rank-16 LoRA adapters on 12 of 28 layers, using the GPU on an Apple silicon Mac. The first 16 layers are frozen and their training activations are cached. Only answer tokens and the end marker contribute to training loss. There is no system message, project note or chat history.

[facts.txt](facts.txt) contains manually written examples based on [ARQ reference material](../knowledge.py), the [execution protocol](../execution/), [ARQ docs](https://docs.arq.fyi/), [GH0ST](https://gh0st.fyi/) and the GH0ST S0UL project README. It contains no chat export, wallet state or signing keys. Project settings are a snapshot. Without a mode signal the same input cannot distinguish two different deployments, so answers should describe both. Live state requires a live source.

[testset.txt](testset.txt) holds separate question wordings on the same subjects, including unrelated questions. These are regression checks, not a blind benchmark. Matching keywords can miss contradictions. Inspect complete answers before making any release decision. No mainnet model change is part of this experiment.

Use Python 3.12 with [requirements-mac.txt](requirements-mac.txt), the b13171 llama.cpp GGML library and the official [tokenizer](https://huggingface.co/Qwen/Qwen3-1.7B/tree/70d244cc86ccca08cf5af4e1e306ecf908b1ad5e). The model and tokenizer are checked by SHA-256. The upstream Qwen3 weights are licensed under Apache 2.0. Keep checkpoints, model images and all disposable validator credentials outside the repository.

~~~sh
python train.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
~~~

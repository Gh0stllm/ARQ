# Qwen v5.6 local experiment

[Training](mixed.py) starts from the combined [v5.5 adapter](../v55/candidate/). There are 36 fee questions and 24 questions on deposit mechanics with paired scenarios. Another 58 earlier questions are replayed. The one-epoch update uses both input formats, an effective learning rate of 0.000004 after warmup, and the original base image.

The twelve questions held out during v5.5 were used to diagnose the earlier model and count as development cases here. No exact test prompt occurs in the new training batch. The candidate now identifies ETH on the mixed Robinhood fee question. However, both local decoders returned a generic live-data disclaimer to a wallet balance request. This fails the requirement to explain wallet visibility. This model is rejected before Contabo scheduling.

~~~sh
python v56/mixed.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-1.safetensors" "$NEW_IMAGE"
python v56/check_mixed.py portable "$TOKENIZER" "$BENCH" "$NEW_IMAGE"
python v56/check_mixed.py routed "$TOKENIZER" "$LLAMA_SERVER" "$NEW_IMAGE"
~~~

The local tests stopped after 11 portable and 31 regular outputs. Both failed the seventh question about reading the user's wallet. The [partial transcripts](evidence/) are retained to explain the rejection. Running the evaluators above without interruption produces the full suite. Use `python v56/assess_local.py "$TOKENIZER"` to reproduce the partial review, which exits nonzero by design.

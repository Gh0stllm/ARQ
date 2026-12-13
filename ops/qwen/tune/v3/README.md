# ARQ Qwen · third training run

This is an isolated candidate. Training starts from the original Q4_K_M image so requantization errors from release 2 do not accumulate. The live archive, model manifest, signing services and consensus rules stay in place.

[Training data](additions.txt) expands the previous corpus with examples about wallet authority, bridge direction, recovery and ordinary questions. [The trainer](train_balanced.py) adds deterministic arithmetic, drops an older normalized duplicate of a mode test and checks for overlap. The set has 511 examples. It uses the same 12 adapted layers and rank 16, four epochs and a peak learning rate of 0.00031. There are no system notes in these examples.

[Development probes](probes.txt) target known mistakes. [The separate comparison](holdout.txt) has eight wallet, eight bridge and sixteen unrelated questions. Compare the fourth epoch with the deployed merged image using identical decoding. Preserve the raw answers and review them for incorrect claims even when they contain the expected words. The original 27 and 12 questions have been seen in past evaluations and are regression checks.

From the parent directory with the [training dependencies](../requirements-mac.txt) and the original artifacts

~~~sh
python v3/train_balanced.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-4.safetensors" "$NEW_GGUF" > merge.json
~~~

Use a new disposable ledger and keys for each staging test. Do not publish keys, trial bundles, server configuration or private chat data. Check the four Category 5 vote pairs, five-second slots, recovery after worker faults and the concurrent mainnet block timings. A successful timing test does not authorize production activation.

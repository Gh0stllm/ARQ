# Qwen v5.2 fee correction

This staging experiment continues v5.1 with one epoch of 189 questions in two formats. The [new examples](fees.py) vary the gas asset, network and payment wording. The [test](evaluate_fees.py) retains the original 74 questions and adds eight fee questions. The portable decoder now answers the earlier Robinhood question correctly. Local regular chat regressed on the receiving smart wallet, so this version is unsuitable for production.

Run from the parent directory using the same dependencies and original image as v5.1.

~~~sh
python v52/refine_fees.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-1.safetensors" "$NEW_IMAGE"
python v52/evaluate_fees.py portable "$TOKENIZER" "$BENCH" "$NEW_IMAGE"
python v52/evaluate_fees.py routed "$TOKENIZER" "$LLAMA_SERVER" "$NEW_IMAGE"
~~~

## Failed quality gate

[The scores](evidence/quality.json) were 79/82 for regular chat and 80/82 for portable inference. Both missed smart-wallet ownership and wallet balance visibility. Regular chat also missed one redemption. The [ledger test](evidence/report.json) verified 152 Category 5 vote pairs across 38 inference slots, 114 test payments, 600 generated IDs and four matching replay roots. There were no late blocks. The quality check is expected to exit nonzero.

~~~sh
python check_trial.py v52
node ../../../evm/test-qwen-tune.mjs v52
python v52/quality.py "$TOKENIZER"
~~~

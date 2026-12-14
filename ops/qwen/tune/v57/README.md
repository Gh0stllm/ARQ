# Qwen v5.7 balance and fee comparison

Staging experiment. Both [v5.6](../v56/) and this revision start from v5.5. The [training pass](balances.py) keeps the previous 118 questions, adds twelve requests for live wallet balances and four questions about which balance covers EVM fees. The 134 questions are processed in the two chat formats, giving 268 training examples.

The [94 checks](check_wallet.py) include all previous local wallet and bridge questions. All count as development checks because earlier mistakes informed training. There is no automatic response replacement and the separate network fee reference does not contribute to a score.

Run from ops/qwen/tune with fresh destinations and the pinned original image.

~~~sh
python v57/balances.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-1.safetensors" "$NEW_IMAGE"
python v57/check_wallet.py portable "$TOKENIZER" "$BENCH" "$NEW_IMAGE"
python v57/check_wallet.py routed "$TOKENIZER" "$LLAMA_SERVER" "$NEW_IMAGE"
~~~

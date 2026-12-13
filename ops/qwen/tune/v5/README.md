# Paired bridge directions

[Trial four](../v4/) sometimes gave withdrawal instructions to users making a deposit. This experiment trains both directions in the same answer. It also compares three fee currencies, distinguishes watch aliases from receiving accounts, and adds time conversions. These targets are scoped to the ARQ and GH0ST workflows in this repository.

The [617-example dataset](train_routes.py) builds on the previous trial. The [16 new checks](check.txt) were set aside before this training run. Earlier evaluation sets are now development checks. This is a small domain-specific experiment. Do not rely on generated text alone to authorize a wallet action.

Use the [parent setup](../) and the original archive image. Run these commands from ops/qwen/tune. Use new directories for every adapter and image. Keep validator keys and private staging bundles outside version control.

~~~sh
python v5/train_routes.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-4.safetensors" "$NEW_IMAGE"
python evaluate.py "$TOKENIZER" "$BENCH" "$NEW_IMAGE" v5/check.txt
~~~

The intended test uses four disposable validators, separate keys and no access to mainnet signing. Training and benchmark scripts do not provide a way to activate a model.

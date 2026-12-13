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

## New questions

We scored the [new wording](check.txt) separately from previously seen regression topics. The manual rubric requires the requested fact, action or limitation and rejects consequential false claims even if the correct token name appears. For an unconfirmed payment the answer must disclose the model's lack of visibility and suggest a check. For a truncated address it must reject the conversion. The questions and scoring are in-house, with one reviewer. They cannot demonstrate general reliability.

| Decoder and prompt | Wallet | Bridge | General | Total |
|---|---:|---:|---:|---:|
| [Release 2, public format](evidence/control.jsonl) | 1/4 | 2/6 | 4/6 | 7/16 |
| [Trial 5, public format](evidence/check.jsonl) | 3/4 | 5/6 | 6/6 | 14/16 |
| [Trial 5, regular chat](evidence/regular.jsonl) | 2/4 | 3/6 | 6/6 | 11/16 |
| [Trial 5, regular decoder without notes](evidence/bare.jsonl) | 4/4 | 5/6 | 6/6 | 15/16 |

Both public-format runs used portable decoding on the same local machine. For the two regular rows take only records with source v5/check.txt. These runs used local llama.cpp and did not publish any questions. The [regular harness](regular.py) includes 12 earlier diagnostics. The control without notes also omits other system instructions. Its differences cannot be attributed to one individual note.

All three new direction questions in the portable run received a description of both directions. One answer failed to identify the EVM gas asset clearly. Another gave an incorrect native address length. Regular chat sometimes lost the direction distinction and failed to reject sharing a recovery code. This candidate must stay in staging.

## Regression checks and limitations

Under the same manual rubric the [32 older questions](evidence/holdout.jsonl) gave 8/8 wallet, 7/8 bridge and 16/16 general. The [previous trial's 16 questions](evidence/unseen.jsonl) gave 3/4, 4/4 and 7/8. Both sets were known during development. The fee failure in the larger set is particularly important because the answer talks about signatures instead of naming the gas asset.

The [review log](review.json) identifies each rejected case. Run `python v5/verify_quality.py "$TOKENIZER"` from ops/qwen/tune. It checks the stored outputs against the tokenizer, prompt format, model identifier, data splits and manual scoring. It deliberately exits unsuccessfully if a reviewed trial answer failed. An earlier [development probe](evidence/probes.jsonl) also gave the wrong response to a Guard question. The [short tests](evidence/fresh.jsonl) exposed a false explanation of the two signatures. These failures override the aggregate scores.

The [first rehearsal](stopped/) exceeded the target on a payment-only slot and stopped before completing inference. It used an independent ledger.

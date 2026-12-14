# Qwen v5.3 wallet and bridge candidate

**Staging only.** The active model, mainnet validator binaries, fee rules and five-second block target remain unchanged.

## What changed

The [v5.1 run](../v51/) got a smart wallet question right on one machine and wrong on the regular chat committee. Its portable decoder reversed the fee currencies on a separate question. [v5.2](../v52/) fixed the reversal but overused the gas answer. [This pass](recipients.py) mixes 65 new examples with earlier questions. It trains 174 questions in two formats, downweights the earlier fee examples and uses a lower learning rate. The [single-turn format change](../v51/format_wallet.py) still applies only to the regular chat rehearsal. The portable decoder gets the raw question. Neither answer is edited before scoring.

## Checks

The [82 local cases](check_both.py) include the earlier 74 wallet and bridge questions and [eight more fee wordings](../v52/gas.txt). These are development checks, including previously failed questions. They cannot demonstrate accuracy on arbitrary prompts, multi-turn conversations or unrelated topics. Training and test questions are compared after normalization.

The [disposable ledger test](package_wallet.py) starts with the owner-versus-contract question and the reversed fee question. Then it checks recovery code safety, the Robinhood deposit and the return from ARQ. The trial includes a missed inference deadline, a conflicting worker result, a missing worker and cold replay. A deferred inference must produce zero tokens and keep all three test payments. Each accepted step generates 20 token IDs. The stress generator continues to 120 IDs per job, including after the first end marker. User-facing answer scoring ends at that marker.

The [regular chat test](regular_wallet.py) requests 29 synthetic answers from four workers in a private network namespace using the reconstructed image. Its signatures bind the requests and answers to the disposable rehearsal. These are separate from the validator votes that protect blocks. Neither receipt type attests that the answer is true.

## Reproduction

Start in ops/qwen/tune with the dependencies in the [parent guide](../). Merge each checkpoint into the same original base image. Use a new path for the adapter output and another for the merged image.

~~~sh
python v53/recipients.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-1.safetensors" "$NEW_IMAGE"
python v53/check_both.py portable "$TOKENIZER" "$BENCH" "$NEW_IMAGE"
python v53/check_both.py routed "$TOKENIZER" "$LLAMA_SERVER" "$NEW_IMAGE"
~~~

Local evaluations use a hash-pinned model. To verify the published rehearsal artifacts after collection, build the certificate verifier from the same repository and use the pinned tokenizer.

~~~sh
python check_trial.py v53
node ../../../evm/test-qwen-tune.mjs v53
python v53/quality_wallet.py "$TOKENIZER" ../../../target/release/examples/ai-certificate
~~~

The signature tests deliberately corrupt copies of the evidence. The regular verifier expects rejection of a truncated certificate, a flipped signature byte and a modified answer. An unreviewed text variation or an incorrect answer blocks the quality check.

## Rejection record

The [quality gate](evidence/quality.json) rejected this checkpoint. Regular chat passed 78/82 locally and 26/29 on Contabo. Portable inference passed 79/82 locally. Remaining issues included address truncation, fee intent and balance visibility. A trial address-length heading still missed two length questions and was discarded. The [replay](evidence/report.json) covered 42 inference slots with 126 test payments and 168 verified vote pairs. Ten deadlines deferred inference. No late blocks were recorded.

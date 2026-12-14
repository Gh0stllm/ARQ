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

## Contabo verification

The [isolated ledger](package_wallet.py) covers a smart-wallet return, two gas questions, a balance lookup and a redemption. The regular chat [committee](regular_wallet.py) verifies 36 answers under the same model hash. The [verification script](quality_wallet.py) checks the two independent local transcripts, the certificate chain from the four test workers and the complete answer review. The earlier 12-question set is retained as a regression set for this revision. A statement that chat cannot read a balance should direct the user to check the correct account and network.

~~~sh
python v57/assess_local.py "$TOKENIZER"
python check_trial.py v57
node ../../../evm/test-qwen-tune.mjs v57
python v57/quality_wallet.py "$TOKENIZER" ../../../target/release/examples/ai-certificate
~~~

## Fresh wording

The [eight new questions](fresh.txt) were frozen in [commit 6d66d8e](https://github.com/Gh0stllm/ARQ/commit/6d66d8ede884317f93571b74bf39699f3c4a0989) after the weights were fixed. [Both local decoders passed eight of eight](evidence/fresh.json), including mixed deposit and gas wording. These are small, in-house checks. They do not establish accuracy on unrelated or multi-turn questions. The raw answer, including any omissions, is evaluated independently of the reference in the website.

~~~sh
python v57/fresh_check.py routed "$TOKENIZER" "$LLAMA_SERVER" "$NEW_IMAGE"
python v57/fresh_check.py portable "$TOKENIZER" "$BENCH" "$NEW_IMAGE"
python v57/verify_fresh.py "$TOKENIZER"
~~~

## Local results

Both decoders passed all 94 [development cases](evidence/local.json). For comparison, the original v5 passed 7 of 16 regular and 14 of 16 portable questions on the subset then available. v5.7 passed 16 of 16 in each mode on that same subset. The [regular answers](evidence/routed.jsonl) include exactly the formatted input. The [portable answers](evidence/portable.jsonl) include the user token IDs and output up to the end marker.

For the earlier Robinhood deposit fee question, both modes now distinguish ETH on Robinhood Chain, wGH0ST on ARQ EVM and ARQ for native transfers. A public reply to the five-second payment question declined to confirm receipt and suggested checking the wallet or explorer. It did not mention looking up the transaction hash. This passes the live-visibility question but is incomplete troubleshooting advice.

These checks cover single-turn wallet and bridge topics. Regular multi-turn behavior and general knowledge were not measured by this suite. Recurring answers are expected because examples share reviewed wording.

## Broader checks and deployment decision

Keep this model in staging. The [additional checks](retention.py) tested six protocol questions and six simple general questions from previous rounds. The [regular decoder](evidence/retention-routed.jsonl) missed two protocol questions. The [portable decoder](evidence/retention-portable.jsonl) missed one. Both passed the six general questions. These scores are separate from the wallet and bridge scores.

| Prompt area | Regular | Portable | Expected |
| --- | --- | --- | --- |
| Inference step | Failed | Failed | 20 token IDs per successful step |
| Block interval | Failed | Passed | Five-second target |
| Public and regular execution, privacy, quorum and Category 5 algorithms | 4/4 | 4/4 | See [execution](../../execution/) and [signing](../../../cat5/) |
| General questions | 6/6 | 6/6 | See [review](retention-review.json) |

The original [v5 portable transcript](../v5/evidence/testset.jsonl) also gave an incorrect inference step size. The [combined review](review_candidate.py) checks exact output digests and rejects this model even if all 94 development questions, eight fresh questions and the hardware tests pass. Run the separate Node vote-pair check above as well.

~~~sh
python v57/retention.py review "$TOKENIZER"
python v57/review_candidate.py "$TOKENIZER" ../../../target/release/examples/ai-certificate
~~~

## Contabo ledger rehearsal

[The signed ledger](evidence/certificates.bin) and [timing report](evidence/report.json) cover the inference phase of a disposable chain. The 34 archive blocks each included a payment. The five prompts then ran alongside three payments per block for 41 blocks. All 600 generated token IDs matched the independent local run. All four replicas replayed to the same root in 71.78 seconds.

| Measurement | Result |
| --- | --- |
| Successful 20-ID steps | 30 |
| Inference deferrals | 9 deadlines, 1 disagreement, 1 unavailable worker |
| Test payments during inference | 123 |
| Verified Category 5 vote pairs during inference | 164 |
| Mean slot start interval | 4.9999 s |
| 95th percentile and worst block work including drift | 3.494 s and 4.226 s |
| Blocks exceeding the five-second budget | 0 |
| Concurrent mainnet sample | 111 consecutive blocks, heights 70,375 through 70,485 |
| Mainnet voting and block interval | Four votes throughout, 5.0022 s mean, 5.0070 s maximum |

One deadline was injected deliberately. Deferrals reduce generated tokens per unit time. The maximum 20 IDs per step is not a guarantee for every block. The [independent verifier](../../../../evm/verify-qwen-tune.mjs) rejected a changed vote, a changed hash-based signature, a changed output and a truncated record. All mainnet observations were read-only.

## Regular chat on Contabo

The [36 regular responses](evidence/committee.jsonl) passed the [wallet and bridge review](evidence/quality.json). Requests averaged 7.86 seconds on the isolated four-worker committee. The verifier checks the exact question, model pin, runtime, source metadata, certificate chain and output. Tests with a truncated certificate, a flipped signature byte and an altered answer were rejected. The verifier explicitly imports the v5.7 case list to avoid a name collision with the earlier 29-question v5.3 list.

The [regular-chat observation](evidence/regular-guard.jsonl) covered 62 blocks, sharing height 70,485 with the ledger sample. Together the two tests cover **172 distinct consecutive mainnet blocks**, heights 70,375–70,546, with four Category 5 votes each. Intervals averaged 5.00226 seconds and ranged from 5.00101 to 5.01601 seconds. These measurements are for this run only. The signed staging evidence and mainnet timing samples belong to separate networks.

The final [combined review](evidence/release.json) rejects this candidate on the three protocol-answer failures. No activation, mainnet model change or sponsored transaction was performed.

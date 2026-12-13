# Fourth candidate · isolated retraining

The third adapter answered the Guard probes but confused a native ARQ address with a 20-byte EVM address. One withdrawal answer identified the tokens without explaining the release. These are material failures for wallet users.

This run starts from the original image again. [Corrections](corrections.txt) replace five address examples and add varied questions on signing, backups, deposits, redemptions and general knowledge. The training set contains 581 examples, with four epochs at peak learning rate 0.00028.

Use [train_refined.py](train_refined.py) instead of the previous trainer with the same four paths. The [shared comparison](../v3/holdout.txt) is now a regression set because its earlier results are known. [Unseen questions](unseen.txt) are separate for this pass. Read the answers as well as the automated counts. A correct word in a reversed instruction is still a failure.

The production model remains at release 2. Neither trial changes the public model, signer or chain.

## Answer review

These results use the portable public template without reference notes. Each item must answer the question, identify the required assets, accounts or units where relevant, and avoid contradictions or unsupported instructions. [Review notes](review.json) list rejected answers. A single reviewer scored these small in-house sets. Some topics recur across training and evaluation, even where the wording differs.

| Set | Model | Wallet | Bridge | General |
|---|---|---:|---:|---:|
| Regression | [Release 2](../v3/evidence/served.jsonl) | 4/8 | 6/8 | 10/16 |
| Regression | [Trial 3](../v3/evidence/holdout.jsonl) | 7/8 | 6/8 | 12/16 |
| Regression | [Trial 4](evidence/holdout.jsonl) | 8/8 | 4/8 | 15/16 |
| New wording | [Release 2](evidence/baseline.jsonl) | 1/4 | 2/4 | 2/8 |
| New wording | [Trial 4](evidence/unseen.jsonl) | 3/4 | 3/4 | 8/8 |

Trial 4 answered both the Ottawa and multiplication questions in the [short check](evidence/fresh.jsonl). It reversed a deposit and missed gas currencies in the larger set. A separate answer mixed up native transfers and bridge burns. These failures block promotion. The general questions cover a few everyday facts, conversions and arithmetic. They cannot establish broad model quality.

From ops/qwen/tune run `python v4/verify_quality.py "$TOKENIZER"` with the upstream tokenizer.json. This verifies checkpoint hashes, prompt encodings, decoded text, automatic scores and review accounting. It reports open failures even on successful file validation. Read full answers before comparing keyword scores.

[Regular chat diagnostics](regular.py) use local llama.cpp with the regular template for [release 2](evidence/regular2.jsonl) and [trial 4](evidence/regular.jsonl). A [control](evidence/bare.jsonl) omits the project notes. These are local generations, separate from the validator results. Trial 4 still confused the return route and gave unsafe advice about a watch alias with notes enabled.

## Contabo rehearsal

The [trial report](evidence/report.json) covers a fresh four-validator ledger. The [34 archive blocks](evidence/upload.jsonl) carried one test payment each. The [next 38 slots](evidence/slots.jsonl) carried 114 payments and generated 600 token IDs across five questions. Eight slots deferred inference while payments continued. Six deferrals were for deadlines, one for disagreement and one for unavailability. The 95th percentile was 3.203 s and the slowest inference-phase slot used 3.559 s including drift. No slot in this trial exceeded five seconds. The earlier third candidate had one late staging slot.

All four validators reconstructed the image and agreed on the final state after replay. The independent verifier checked 152 Category 5 signature pairs for heights 39–76. Mutations to votes, hash signatures, output tokens and record length were rejected. The [mainnet observer](evidence/guard.jsonl) saw four votes at every height from 63557 through 63658 with intervals between 5.001 and 5.011 seconds. Mainnet still ran release 2 throughout. This finite trial cannot predict sustained production load.

Run `python check_trial.py v4` in ops/qwen/tune for consistency, heights, comparison against [portable output](evidence/mac-full.jsonl), and timings. Run `node evm/test-qwen-tune.mjs v4` from the repository root after installing the evm dependencies to verify the inference-phase certificates and rejection cases.

We also screened [epoch three](evidence/epoch3-holdout.jsonl) with the same portable decoder on the regression and [new wording](evidence/epoch3-unseen.jsonl) sets. It gave the reverse route on b_in and misapplied the Guard policy to b_reversal. It was never deployed or used in the timing results above.

# Qwen v5.5 wallet and bridge evaluation

This candidate is for isolated testing. The source here does not replace an active model, update consensus, submit paid prompts or touch a wallet.

## Model

The fee-focused [v5.2](../v52/) run corrected a gas reversal but lost some smart-wallet accuracy. Rebalancing with [v5.3](../v53/) helped with ownership and hurt some address-length questions. Both descend from the same [v5.1](../v51/) checkpoint. Their low-rank factors have the same orientation and shape. The first interpolation, v5.4, gave the earlier checkpoint 75% of the weight, with 10% for v5.2 and 15% for v5.3. It immediately failed the Robinhood gas question on the portable decoder. It was stopped locally.

[The second interpolation](blend.py) uses 40%, 32% and 28% respectively. These are development choices informed by the errors above. The factors are blended before the single Q4 conversion. There is one resulting image for both modes. Neither decoder gets a correct answer from the scoring harness. The [regular formatter](../v51/format_wallet.py) is part of the candidate and must be tested with it. It preserves multi-turn history. Public questions still use the original validator tokenization.

## What to verify

* Robinhood Chain uses ETH for fees. ARQ EVM charges wGH0ST. Native ARQ transfers have a separate ARQ fee.
* A smart wallet and its owner can have different addresses. A Watch alias grants no authority to sign. The full receiving wallet must be checked. Cutting a native 32-byte ARQ address to 20 bytes is unsafe.
* Deposits lock GH0ST on Robinhood Chain and credit wGH0ST on ARQ. Redemption burns wGH0ST on ARQ to release GH0ST on Robinhood Chain.
* A chat answer cannot establish receipt of a payment or prove a wallet balance. Never send wallet recovery material in a prompt.

[The 82 local cases](test_candidate.py) cover the earlier 74 questions and eight fee challenges. Both modes receive the same synthetic user questions. The [regular Contabo committee](regular_combined.py) checks 32 of those. [The ledger rehearsal](package_combined.py) focuses on five previously difficult cases with three simultaneous payments in every inference slot. Jobs request 120 IDs in steps of 20, including IDs beyond the answer end marker to keep load constant. Only the actual answer counts toward the quality score. An incomplete or invalid inference step must defer while payments continue.

These questions were used during development. Even a perfect score is insufficient to claim general accuracy. The synthetic tests do not use customer messages, real wallet state or live transfers. A verified signature commits to the output and cannot establish truth.

## Reproducing the comparison

Run from ops/qwen/tune using the same [base image and dependencies](../) as v5.1. Use fresh output paths. The generated adapter should match [the manifest](candidate/manifest.json).

~~~sh
python v55/blend.py "$CHECKPOINT"
python merge.py "$ARCHIVE" "$GGML_LIB" "$CHECKPOINT" "$NEW_IMAGE"
python v55/test_candidate.py portable "$TOKENIZER" "$BENCH" "$NEW_IMAGE"
python v55/test_candidate.py routed "$TOKENIZER" "$LLAMA_SERVER" "$NEW_IMAGE"
~~~

Verification after collecting evidence uses the pinned public test roster, the original tokenizer, the Rust certificate verifier and the JavaScript Category 5 verifier.

~~~sh
python check_trial.py v55
node ../../../evm/test-qwen-tune.mjs v55
python v55/quality_combined.py "$TOKENIZER" ../../../target/release/examples/ai-certificate
~~~

The quality gate reconstructs the adapter, checks the exact prompt and token decoding, verifies the regular test certificates, checks fee direction and requires review of any answer differing from the expected text. The certificate checks include intentionally invalid copies. The live chain is sampled separately during the rehearsals.

## New wording

The [additional twelve questions](holdout.txt) were committed after the model weights were fixed and before their first evaluation. Both modes passed all 82 development cases locally. The [separate check](evidence/heldout.json) gives regular chat 12/12 and portable inference 11/12. The public answer to the Robinhood deposit fee question explained the bridge route and omitted ETH. One earlier public answer correctly declined live confirmation but gave only account and explorer guidance. This candidate is unsuitable for unattended financial instructions.

A separate fee reference in both web views lists the assets for the three networks. It leaves the request, answer, copy button and signed records unchanged. It cannot turn a missed model question into a pass. Run the checks below from ops/qwen/tune. The held-out check exits nonzero for this checkpoint. The browser test uses isolated temporary profiles and simulated responses on loopback.

~~~sh
python v55/verify_heldout.py "$TOKENIZER"
python v55/check_ui.py "$CHROME_BINARY"
~~~

## Staging record

All [32 regular worker answers](evidence/committee.jsonl) passed the development checks. The ledger [replay report](evidence/report.json) records 42 inference slots, 126 concurrent test payments, 168 verified Category 5 vote pairs, 600 generated IDs and four matching state roots. Ten slots deferred inference on deadline, one on disagreement and one on worker unavailability. None missed the five-second slot budget. The separate new-wording failure still excludes this revision from promotion.

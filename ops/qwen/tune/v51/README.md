# Qwen v5.1 wallet and bridge rehearsal

Staging only. The [trainer](refine.py) resumes the pinned [v5 adapter](../v5/candidate/) on the original frozen Qwen3 1.7B image. It never overwrites a checkpoint. The three-epoch run uses 703 distinct training questions. Of these, 275 wallet and bridge questions also appear with the actual regular chat template and project notes. The public format still contains just one user question and the assistant prefix. Only answer tokens contribute to loss.

The [dataset](data.py) distinguishes Robinhood gas from ARQ EVM and native fees, native and EVM recipient formats, deposit and redemption directions, smart wallet ownership, watch aliases, recovery, Guard approvals and payment visibility. The address examples teach length and verification. A length alone cannot establish ownership. See the [EVM specification](../../../../evm/MAINNET.md), [project reference](../../knowledge.py) and [bridge](https://bridge.arq.fyi/).

The [test suite](compare.py) compares the unedited outputs of the regular service template and the portable validator decoder. It includes [16 new wordings](check.txt) and 46 previously used wallet and bridge questions. No normalized test question is included in training. The two modes must be assessed separately. A correct keyword alone is insufficient.

The [Contabo rehearsal](package_trial.py) specifically exercises EVM gas, recipient truncation, recovery-code disclosure, a deposit and a redemption. Use a new disposable chain and keys for every run. Only the rehearsal can sign test transactions. The local evaluations have no network wallet access.

## Reproduce

Use the dependencies and original image described in the [parent directory](../). Run from ops/qwen/tune with new output paths.

~~~sh
python v51/refine.py "$ARCHIVE" "$GGML_LIB" "$TOKENIZER" "$NEW_RUN"
python merge.py "$ARCHIVE" "$GGML_LIB" "$NEW_RUN/epoch-3.safetensors" "$NEW_IMAGE"
python v51/compare.py v51 portable "$TOKENIZER" "$BENCH" "$NEW_IMAGE"
python v51/compare.py v51 regular "$TOKENIZER" "$LLAMA_SERVER" "$NEW_IMAGE"
~~~

The scripts fail on mismatched image or adapter hashes. Regular decoding uses a loopback-only server. Neither evaluation sends a user question to mainnet.

## Recipient questions in regular chat

Some watch-only questions pulled in bridge notes and the model answered a different question. The [trial formatter](format_wallet.py) uses the existing public single-question template when a standalone question is about a recipient, truncated address or watch alias. The regular service still uses its own decoder and private request path. This formatting choice cannot publish a message. Multi-turn history and other prompts retain the regular template. The mainnet public template is unchanged.

The [routed run](route_trial.py) uses the same model and generation parameters as the regular comparison. This change followed inspection of the first comparison. Results for this configuration are development scores. For the unmodified v5 baseline see [regular](evidence/v5-regular.jsonl) and [portable](evidence/v5-portable.jsonl).

## Disposable regular committee

After a complete portable replay, [bundle_regular.py](bundle_regular.py) selects the 16 new and 10 previous wallet and bridge checks plus two Guard checks. The [regular runner](committee.py) loads the reconstructed image in a separate network namespace. Four fresh test keys sign the computed answers. The request anchor contains the staging height, replay root and model digest. These are test receipts. They have no public-chain inclusion or value. The trial runner is intentionally unable to use mainnet signing resources.

## Development record

The 16 first-use questions were authored before the training run. Using the same rubric, v5 answered 7/16 correctly in regular chat and 14/16 in the portable decoder. The [new adapter with the original regular template](evidence/regular.jsonl) scored 14/16. Its two failures confused wallet ownership with transfer direction. On 46 earlier questions that template missed address truncation and balance visibility.

The [recipient-only formatter](evidence/recipient-only.jsonl) scored 16/16 and 45/46. Its remaining error was offering a transaction lookup when asked to read a wallet balance. The latest formatter also selects the shorter template for single-turn wallet balance queries. It changes one prompt in the original suite. Neither template gives Qwen wallet access.

The [12 follow-up questions](final.txt) were chosen after the recipient fix. No prompt in this set changed with the balance fix. The [evaluation script](final_check.py) uses the same model, settings and question text. All these sets are small in-house checks of known ARQ and GH0ST topics. Trained answers repeat across question wordings. The numbers measure response correctness on those wordings only.

[Review decisions](review.json) use the case name and a SHA-256 digest of the complete output. An exact match to the corresponding reviewed fact passes directly. Other answers require manual review for the requested fact and unsafe or contradictory additions. The recorded text and token IDs are never rewritten for scoring. Timing, signatures and output correctness are separate checks.

## Verdict

Keep this version out of production. Regular chat with the formatter passed 74 of 74 local checks. The portable decoder passed 73 of 74. On the earlier Robinhood fee question it reversed ETH and wGH0ST. The [raw portable transcript](evidence/portable.jsonl) retains the error. Its [Contabo rehearsal](evidence/report.json) completed 34 archive slots and 37 inference slots within the block budget. Five inference deadlines and two other safety checks deferred work while payments continued. A successful replay says nothing about the truth of an answer.

The [Contabo regular chat receipts](evidence/committee.jsonl) verified for 28 requests. Only 27 answers passed. The answer to `new/smart` described the bridge route instead of resolving a contract wallet versus its owner. The identical input passed on the local regular decoder. The [quality gate](verify_outputs.py) must exit with an error for this revision even after all receipt checks pass.

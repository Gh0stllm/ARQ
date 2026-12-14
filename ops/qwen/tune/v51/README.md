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

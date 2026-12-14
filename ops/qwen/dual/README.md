# ARQ inference with the original Phi-4 Mini and Gemma 3 4B weights

These experiments use the same Q4_K_M GGUF files and four-seat Category 5 staging ledgers as the [model comparison](../compare/). Each model runs alone on its own 18-vCPU Contabo machine. The trial gives each of the four CPU workers four threads, with a combined 16-CPU quota. The production validators and live Qwen service use separate infrastructure.

The earlier corpus preparation stopped during feature extraction. No updated model was produced. The public examples in data.py, check.json and extra.txt are unused research material. The staging processes never receive those files. Each model image is rebuilt from its own signed archive and checked against [the original hashes](../compare/models.json).

## Measured on 14 December 2026

The final run reached 20 output tokens per five-second block on both staging ledgers. Each ledger processed 18 consecutive blocks, three signed prompts, 360 generated IDs and 54 transfers per run. Each block had four Category 5 votes. Across all three runs on both ledgers that adds up to 108 blocks, 324 transfers and 2,160 generated IDs, including the repeated prompts.

| Original model | Direct, under 5 s | Immediate overlap, under 5 s | Signing head start, under 5 s | Final mean work | Final slowest work |
| --- | ---: | ---: | ---: | ---: | ---: |
| Phi-4 Mini Instruct | 17/18 | 18/18 | 18/18 | 3.187 s | 3.832 s |
| Gemma 3 4B IT | 12/18 | 16/18 | 18/18 | 3.848 s | 4.785 s |

Final start intervals were 4.99995–5.00006 s for Phi and 4.99781–5.00228 s for Gemma, rounded outwards. The 17 gaps per model averaged 5.000 s. Transaction completion time varies within those intervals. Gemma's smallest observed margin was 215 ms. This duration leaves little room for extra work or interference. The trial does not establish a production latency bound.

Every run used the same three questions per model. Each candidate reproduced its own original 360 output token IDs in both scheduling variants. Accuracy is a separate concern. In the lunar phases question, Phi incorrectly attributed ordinary phases to Earth blocking sunlight. Gemma described the changing view of the illuminated portion. Neither model received ARQ-specific tuning. Do not use generated wallet addresses, fees or live status as authoritative data.

The [Phi trace](evidence/priority3.jsonl) and [Gemma trace](evidence/priority2.jsonl) contain the signed request identifiers, token IDs, block roots, payments per block, timing and audit records. The three phases are sequential on each separate chain. The public logs allow consistency checks. The actual ledgers and their private signing material remain outside the repository.

## Direct execution

Each chain resumes at its verified height 90. Before signing another block, the four workers replay all existing blocks with the new thread count. Each of three prompts generates exactly 120 token IDs across six blocks, with three fresh transfers in each block. Generation continues to the fixed token limit, so text can end in the middle of a thought. Each worker starts from the whole prefix for every slice. After height 108 the processes stop. Fresh workers reconstruct the image again and verify all signatures and state roots from genesis.

## Overlapping execution and signatures

On a continuation, each worker can derive the next input from its current prefix and the 20 new IDs. A worker begins one more inference while signatures for the current block are being collected. Each seat has its own thread, inference process and pending result. A result can only be consumed when the full token prefix and all decoder options match. A miss starts normal execution. At most one speculative slice is retained per seat. The window is discarded after six slices. This is specific to these fixed-length requests.

Validators still check the transaction, height, request ID, cursor, proposed state, signatures and quorum. No vote, transfer or block is prepared speculatively. Cold replay uses the original two-thread workers with the scheduling experiment disabled. The report checks that each prompt and every output ID exactly match the earlier direct run.

## Giving signatures a head start

The final experiment starts at the verified height 126. When a prompt opens, the first continuation waits 1.55 seconds before competing with signature generation for CPU. Later continuations run immediately. Neither model weights nor voting rules change. This fixed delay was selected from the timing of the first two trials. It needs separate testing on other machines and workloads.

## Reproduction

1. Use the original isolated fixture and runtime from the [comparison](../compare/). The runners intentionally reject a mismatched chain, model, parent or previously used signing height.
2. On the isolated server, place a copy of compare/results.json named prior.json alongside pace.py and pace.sh. Run `sh pace.sh 2` for Gemma or `sh pace.sh 3` for Phi, saving stdout as pace2.jsonl or pace3.jsonl. The scripts require the corresponding private test state. Public files contain no signers.
3. Check the verified phase and root at 108. With the first unit stopped, run `sh ahead.sh INDEX VERIFIED_ROOT` with ahead.py in the same directory. Save stdout as ahead2.jsonl or ahead3.jsonl. Never reset a signing journal or retry a signed height.
4. After the replay verifies height 126, use `sh ahead.sh INDEX VERIFIED_ROOT priority` with that new root. Save stdout as priority2.jsonl or priority3.jsonl.
5. Run `python3 -B test_ahead.py`, then `python3 -B test_report.py LOG_DIRECTORY` and `python3 -B report.py LOG_DIRECTORY`. The checked-in [evidence](evidence/) directory can be used as LOG_DIRECTORY to verify the reports without any signer. The report checks log consistency. The Rust validators perform cryptographic verification inside staging.

Work time runs from transaction signing to the fourth local commit. The overlapping trial begins some computation during the preceding block. Start intervals show how closely the workload follows the five-second schedule. Cold reconstruction, tokenizer preparation, audit and planned restart time are separate. These are isolated four-seat tests with one active request per chain. Longer prompts, simultaneous users, cross-server voting and recovery under load require separate measurement.

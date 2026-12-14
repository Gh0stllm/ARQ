# ARQ model comparison on Contabo

These tests use private, disposable ARQ ledgers. No production wallet, paid transaction, validator enrollment or model replacement is involved.

## Results from 14 December 2026

Phi-4 Mini had the most time left for other work in the six-block test. Its slowest block took 3.73 seconds, leaving 1.27 seconds of the five-second interval. At four tokens per block that is only 0.8 output tokens per second for the chain. The trial is too short to establish performance over a full conversation or after host failure.

| Candidate | GGUF size | 20 tokens, open | 20 tokens, resume | Four tokens, slowest of six | Within five seconds in series |
| --- | ---: | ---: | ---: | ---: | ---: |
| Phi-4 Mini Instruct | 2.49 GB | 4.42 s | 5.73 s | 3.73 s | 6/6 |
| Gemma 3 4B IT | 2.49 GB | 5.33 s | 5.53 s | 4.66 s | 6/6 |
| Qwen3.5 4B | 2.74 GB | 6.00 s | 7.34 s | 4.78 s | 6/6 |
| Qwen3.5 9B | 5.68 GB | 7.47 s | 8.28 s | 6.01 s | 0/6 |

Each model matched five of twelve unassisted questions under the more permissive scoring rule. All four missed the official wallet URL and the ARQ EVM gas symbol. The 9B model also answered the signed quorum question incorrectly. No candidate met both timing and answer quality requirements for mainnet. Keep wallet destinations and fee symbols in verified application data. Do not rely on generated answers for those values.

The [per-model records](results.json) include chain identifiers, model hashes, final roots, timing samples, signed request identifiers, generated text and diagnostic grades. Model restoration alone took 9.04 to 21.98 seconds across the first trials. Recovery needs to be measured separately from steady operation. The two jobs per host overlapped for part of testing, so exact rankings may change with load.

## What was measured

Each [pinned model](models.json) has a distinct chain ID, key set, roster and chunk manifest. The two standby servers each have 18 virtual CPUs and 94 GiB RAM. Each runs two separate staging jobs with four seats per job, private networking, an eight-CPU quota and a 24 GiB memory limit. The 4B Qwen and Gemma jobs share one machine. The 9B Qwen and Phi jobs share the other. A cgroup peak includes cached files. It is not an estimate of model RAM in isolation.

The import fills each signed block with up to 32 MiB of model data and a fresh payment. Import runs without artificial pauses. A full replay on each seat checks the archive against the database. Workers use a GGUF rebuilt from the committed bytes, checked against the original SHA-256. All four seats vote on every block. This is the existing four-seat Category 5 test infrastructure. The independent twelve-seat failover test used a different ledger and workload.

The signed inference asks whether eight remaining validators can meet an eight-vote threshold. The run starts with 20 output tokens and three payments. Six malformed or stale requests must fail. The next block contains three payments with no inference. The test then destroys all four inference processes, reconstructs the image again, and resumes for another 20 tokens. Each seat must converge on the same final root and replay the ledger from genesis. A second signed question asks which is larger, 9.11 or 9.9. It uses two steps of four tokens and three payments in each. It runs only on the exact verified final root of the first test.

Slot work includes transaction signing, validator execution, agreement and commit. It excludes deliberate maintenance gaps, model reconstruction, post-commit checks and final audits. Each pair of inference steps is one sample. Finishing both under five seconds does not establish sustained production throughput. The first and second prompts differ in length and content. The shorter run does not restart between steps. Its time cannot be extrapolated to long conversations or twelve seats.

## Interpretation

The separate [local questions](../four/compare.py) run on the archive-restored workers outside consensus with up to 40 output tokens and no reference notes. They probe project facts, simple calculations, safety and reasoning. The [report](report.py) records both a strict first-line match and a second measure accepting equivalent decimal forms and leading yes/no or old/new answers. Neither grades an entire explanation. Only the checked hit flags are published for these questions, to avoid sharing invented wallet addresses. A third request tests six consecutive blocks as described below. The signed runs use fixed-length generation, so the raw answer may end mid-sentence or include template markers.

The [earlier trial](../four/) used a different 1.67 GB Qwen3 4B Instruct image. Its 50-part archive passed replay. Opening 20 tokens took 15.68 seconds. Resuming after a restart failed when the worker exceeded the old timeout. The four Q4_K_M trials use two CPU threads per seat, a 128-token microbatch, disabled prompt caching and a longer diagnostic timeout. The five-second performance criterion is unchanged.

## Reproduction

Use a fresh private work directory per model. Download the exact file and revision from the corresponding Unsloth GGUF repository and verify its size and SHA-256. Generate the manifest as one lowercase SHA3-256 digest per consecutive 33,554,432-byte chunk, including the final partial chunk. The runtime archive is pinned in [manifest.py](../consensus/manifest.py). Use the locked Rust dependencies and the musl target described in the [consensus trial](../consensus/README.md).

Run the builder with the model's zero-based index and its manifest. Place the private candidate.tgz and run.sh in a fresh directory on a disposable host with runtime/model.gguf, runtime/runtime.tgz and runtime/deps. Run the script as root with a unique trial ID, capturing stdout. Never commit the private bundle, signer files or state directory. After the first run has exited successfully, use short.sh and short.py with the same ID and the exact final root from the result event. Do not repeat a height or discard a signing record to retry a failed test.

Save each first log as testN.jsonl, each second log as shortN.jsonl and the first cgroup memory-peak value as a line in shortN.err. After completing the longer trial below, run the report with the log directory. This report checks internal consistency of logs. The independent signature and replay checks occur in the validator on each server.

## Longer four-token trial

A third request on each ledger uses the same two fee facts in the prompt. This measures use of supplied information separately from the unassisted questions. The first block opens the request and the next five resume it, each carrying four output tokens and three payments. Start the series.sh and series.py files with the same trial ID and the final root from the short run. Save stdout as seriesN.jsonl. The report verifies that the three requests form a single history per candidate, with matching roots after each full replay. Run test_report.py with the log directory followed by the four indices to test rejection of mutated logs.

These are real signed transactions on test networks. They have no effect on balances or model access on ARQ mainnet. Scripts create no public signing or inference service. The chain ID and roster differ for every build. Never run these scripts on a production ledger.

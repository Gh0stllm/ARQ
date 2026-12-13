# GPT-2 Small on ARQ

This package is the ordered archive contract. The weights live in the arguments of signed calls retained in ARQ mainnet block history. The on-chain contract holds the publisher, expected SHA3-256, upload count, latest result commitment and generated IDs in five 32-byte slots. Execution requires the native GPT-2 extension in the mainnet validator build.

## Mainnet result

[Block 59260](https://explorer.arq.fyi/#block/59260) contains the first native inference call. Its [public receipt](https://explorer.arq.fyi/v1/blocks/59260) identifies the transaction. The [decoded result](verified-output.json) includes the four selected IDs, the digest of each vocabulary score vector and the result commitment.

| Prompt | Generated continuation | Generated IDs |
| --- | --- | --- |
| `The capital of France is` | ` the capital of the` | 262, 3139, 286, 262 |

The answer repeats part of the question. An independent integer reference matched all four token choices and all four score digests. This single run tests agreement on execution. It tells us little about answer quality or sustained throughput.

The [27 archive blocks](blocks.json) cover deployment, the first chunk and 25 batches at heights 59218 through 59242. The 2,323 weight calls and deployment cost 0.294350690 ARQ. The inference cost 0.000766114 ARQ, bringing total native fees to 0.295116804 ARQ. No value was transferred.

The coordinated upgrade left a gap of 1,004.5 seconds between proposals 59216 and 59217. The 25 bulk proposals then spanned 119.011 seconds from first to last. The interval leading into the inference block was 5.835 seconds and the following interval was 9.171 seconds. These intervals include block scheduling and consensus.

## Model

The source is [OpenAI GPT-2 Small](https://huggingface.co/openai-community/gpt2/tree/607a30d783dfa663caf39e06633721c8d4cfcd7e), 124,439,808 unique parameters. The deployment payload includes the upstream notice and pinned checkpoint digest. The quantized image occupies 127,716,426 bytes. Its SHA3-256 is `2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1`. The fixed-point implementation can diverge from floating-point GPT-2.

* The embedding has 50,257 rows of 768 signed 8-bit values, each preceded by a big-endian unsigned Q24 scale. The same weights score outputs. The 1,024 position vectors use signed Q12 values.
* The final normalization precedes 12 transformer layers in the file. Each layer has two normalization records, a combined query/key/value matrix, attention projection, feed-forward expansion and output projection. A normalization record holds gamma then beta as signed Q12. Matrix rows contain a signed Q12 bias, unsigned Q24 scale, then signed 8-bit weights.
* The last two tables are 4,097 big-endian unsigned Q24 exponential samples and 2,049 big-endian unsigned 16-bit Q12 hyperbolic tangent samples. Other fixed-point records use 32-bit big-endian integers. Integer divisions truncate toward zero.

## Verify the model

The manifest is [block 59184](https://explorer.arq.fyi/v1/blocks/59184) and [block 59185](https://explorer.arq.fyi/v1/blocks/59185) contains the first 55,000 bytes. The archive address is `1af239e8d29debfaccd4acf09cfb252a8c0625714ff4ed3557bed1bd63ae1a35`. Each call carries a four-byte little-endian index followed by up to 55,000 model bytes. Batches have a maximum of 96 calls. Validators check the original envelope signature, sender policy, nonce, zero value, gas, contract address, index and execution success for each call. A rejected entry invalidates the batch.

Run the following command from the repository root with Python 3 and the Rust toolchain installed. Allow about 300 MB of free disk space plus build dependencies.

```sh
python3 contracts/gpt2-archive/recover.py weights.bin
```

The verifier obtains the public commit archives listed in `blocks.json`. It checks the pinned mainnet chain and roster, signatures from at least three distinct seats under both ML-DSA-87 and SLH-DSA-SHAKE-256s, exact deployment and first call hashes, signed batch bodies, chunk order, size and overall digest. It verifies adjacent parent links where available. Full ledger replay also checks unrelated blocks and all intervening state transitions. The verifier writes a new output file only after the content matches. Archive availability remains dependent on retaining public history.

## Native execution

A mainnet validator uses the reconstructed, read-only file under `/opt/arq-chain/models/<sha3-256>.bin` as its cache. Every inference checks the file digest. A missing or corrupted file prevents inference validation. Nodes replaying from genesis must provision this file from the preceding archive blocks.

A direct zero-value native call from the archive publisher uses the bytes `ARQ_GPT2_RUN_V1`, output count (u8), prompt length (u8), then prompt token IDs (u32 little-endian). The initial version limits output to four tokens, with a combined prompt and output length of ten or less. Tokenization and display are client operations. Each validator performs the transformer passes and greedy decoding with first-index tie breaking. No inference API or external sampler is used.

The output begins with `ARQ_GPT2_OUTPUT_V1`. Each step adds the selected ID (u32 little-endian) and SHA3-256 of all 50,257 logits encoded as signed, 32-bit big-endian integers in vocabulary order. Slot 04 repeated 32 times holds SHA3-256 over `ARQ_GPT2_RESULT_V1`, the exact request and the output. Slot 05 repeated 32 times holds the output count, IDs and zero padding. The certified root covers both slots. Historical results can be recomputed by replay.

Native gas adds 80,000 per transformer position and 30,000 per scored vocabulary to the ordinary transaction charge. This is a publisher-only demonstration. All validator processes currently share one physical host. Prompts and outputs are public.

## Mainnet replay and recovery · 13 December 2026

[Block 61,486](https://explorer.arq.fyi/#block/61486) contains a [single publisher call](https://explorer.arq.fyi/#tx/e4059d40cf5d0be27bd8e5b745059c90d9b1ad732191197b94d5de6e8ab7322e). The prompt `Hello` (15496) produced a comma (11). The [reference output](verified-61486.json) matched the digest of the 50,257 integer scores, the generated token and the result commitment in each of the four replicas. All four Category 5 signature pairs were checked against the block statement. The charge was 0.000116098 ARQ with zero value transferred. [Open the run](https://explorer.arq.fyi/#ai/runs/61486).

The submitter created the private round directory under the wrong operating system account. The validator services lost access to the candidate and restarted. This caused an 864.992-second gap between public updates. Recovery restored ownership and permissions on the original round, preserved the candidate bytes, and waited for all four validators to audit their certified history from genesis. There was no replacement transaction. The five-second target stayed configured. The 48 proposal intervals from heights 61,488 to 61,535 averaged 4.961 seconds, ranging from 4.951 to 5.011 seconds. These statistics exclude the interruption. This run cannot demonstrate uninterrupted inference at the five-second target.

The proposer now checks the service account against the rounds directory owner before admission. The public projection can report a delayed vote on a fresh validator start marker. That notification only describes work in progress. Confirmation still requires the signed block. A live browser observed voting and confirmation on the previous explorer during recovery. The rebuilt explorer was checked separately with historical block data and simulated pending responses.

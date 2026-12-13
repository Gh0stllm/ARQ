# Qwen receipts on ARQ mainnet

[Open the receipt](https://explorer.arq.fyi/qwen/#receipt/9dbdbd86562f3a23338fc27ff73abd1cfd3bed7d3b29293a926713ffad77ddfd) · [Block 61,228](https://explorer.arq.fyi/#block/61228) · [Chat](https://qwen.arq.fyi/)

On 13 December 2026, block 61,228 carried a commitment to one signed Qwen answer alongside one native payment. The [public record](receipt.json) contains the inclusion path and block metadata. The transaction paid 5,773 base units. The commitment used no additional transaction slot or fee.

## What the receipt proves

Four model processes on one host sign matching results under session keys. The chat service verifies both signatures from each process before queuing a receipt hash. The public link checks the Merkle path against the block and the validator signatures against the pinned ARQ roster. To check the answer itself, download its signed JSON in chat and open it locally in the verifier. It may contain conversation history. Keep that file private.

The live check verified all eight AI signatures, the inclusion path and four validator pairs of ML-DSA-87 and SLH-DSA-SHAKE-256s signatures. The chain records a commitment. It does not execute Qwen, publish the chat or establish that an answer is correct.

## Block production

The qwen-mainnet build recognizes the format from height 61,160. Production selection started after height 61,205. With ARQ_QWEN_ATTACH=1 the chat service queues hashes as empty files. The producer checks the qwen-enabled marker under its state directory. It can attach up to 32 receipts in a 55-byte header to a V1 batch of one to three payments within 60,000 bytes. Receipts wait for an eligible batch. Payments never wait for inference.

Install [live.py](../live.py) as qwen_live.py alongside merkle.py for chat, proposal and publication. The public fleet example accepts a signed payment batch under the submission lock. The operator's local wallet and scheduling policy are separate. The producer saves the ordered hashes with the round for path reconstruction and acknowledges them after commitment. Disabling selection stops new attachments. Retain compatible validator and archive readers to replay existing blocks.

## Observations during activation

[Timing records](timing.jsonl) cover 63 consecutive heights from 61,168 through 61,230. The observer checked four validator pairs at every height. The 63 proposal intervals measured against each preceding proposal averaged 4.995 seconds, ranging from 4.951 to 5.056 seconds. The 25 intervals after the switch averaged 4.986 seconds. Height 61,228 followed its predecessor by 4.997 seconds. Public updates can arrive later. The largest observed gap between publications was 6.055 seconds. This short activation window includes one test attachment and cannot establish sustained performance under load.

The explorer showed the Qwen voting animation during the live test. Browser fixtures exercised the pending and confirmed states for both Qwen and GPT-2. The GPT-2 check used simulated responses.

To reproduce the public proof check with the [viewer dependencies](../../../../sites/explorer/qwen/README.md), save the [block certificate](https://explorer.arq.fyi/v1/blocks/61228/finality/certificate.bin) locally and run from the repository root.

```sh
ARQ_QWEN_CERT=/path/to/certificate.bin node --test evm/qwen-receipt.test.mjs
```

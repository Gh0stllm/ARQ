# ARQ Studio

| ARQ execution layer | Image source | Slots |
| --- | --- | ---: |
| [Gemma 3 4B IT](https://gemma.arq.fyi/) | [Archive manifest](../../models/manifest.json) | 2 |
| [Phi-4 Mini Instruct](https://phi.arq.fyi/) | [Archive manifest](../../models/manifest.json) | 2 |
| [GLM-4.7 Flash](https://gemma.arq.fyi/glm/) | [Unsloth GGUF](https://huggingface.co/unsloth/GLM-4.7-Flash-GGUF) | 1 |
| [Huihui GLM-4.7 Flash](https://phi.arq.fyi/glm-open/) | [Huihui community variant](https://huggingface.co/mradermacher/Huihui-GLM-4.7-Flash-abliterated-GGUF) | 1 |
| [Huihui Qwen3 4B](https://gemma.arq.fyi/huihui/) | [Huihui GGUF](https://huggingface.co/mradermacher/Huihui-Qwen3-4B-Instruct-2507-abliterated-GGUF) | 1 |
| [Dolphin Mistral 7B](https://phi.arq.fyi/dolphin/) | [Dolphin GGUF](https://huggingface.co/bartowski/dolphin-2.9.3-mistral-7B-32k-GGUF) | 1 |

Gemma and Phi have mainnet archive jobs. The other four images live on
the execution servers. [Revision, byte length and SHA-256 pins](../../models/execution-images.json)
identify each file. GLM uses two CPU cores per host, a 24 GiB memory
limit, one slot per variant and a 3,072-token context. The regular chat
gateway accepts up to four prior exchanges and requests up to 384 output
tokens. Long turns can exceed the context or reach the time limit.
The two GLM variants share the [Z.ai base](https://huggingface.co/zai-org/GLM-4.7-Flash).
[Huihui](https://huggingface.co/huihui-ai/Huihui-GLM-4.7-Flash-abliterated)
changes refusal behavior. Check model answers before relying on them.

### Activity receipts

Regular chat sends text to the model server over TLS. The [browser](../../../sites/studio)
keeps up to 20 chats per model in tab storage. Clear them on shared devices.
Private chat on Gemma and Phi skips activity publication. The server still
sees text during inference.

For each accepted regular turn the gateway queues a random prompt marker.
The final reply gets a SHA-256 commitment to the trimmed UTF-8 answer with a
fresh secret nonce held by the browser. The model ID and phase are public.
Neither the text nor the nonce goes into the activity batch. Timing can
link events. An interrupted request may have only a prompt receipt.

The collector acknowledges events after spooling. A bounded SQLite queue on each
execution server retains commitments through normal restarts. If the
collector falls behind and space runs low, the gateway stops accepting
regular turns until the backlog clears. Disk loss can still lose pending
receipts. Existing services require the CacheDirectory settings in install.sh. Check inclusion using
[Model Activity](https://explorer.arq.fyi/models/). A batch of up to 32
receipts shares a Merkle root in a payment block. Inclusion demonstrates
that ARQ recorded the commitment. It does not establish which weights
produced the answer or whether it was correct.

### Mainnet check at [block 80,913](https://explorer.arq.fyi/#block/80913)

Both GLM routes returned “Forty-two” to the same multiplication question.
The two prompt markers and two salted reply commitments shared a block
with eight validator signatures. The release check recomputed the answer
commitments in memory and verified all four paths against the signed body.
The links below let you inspect the public inclusion records.

- GLM-4.7 Flash · [Prompt](https://explorer.arq.fyi/models/#1dab65cb6f2535187efd818d6cdc77c038dc5410f5dfa986f026ab543801bf9c) · [Reply](https://explorer.arq.fyi/models/#c6f839a536d23011c8adcffde02a8a3776d48ac4f860fb73fc28e11f37c4895e)
- Huihui GLM-4.7 Flash · [Prompt](https://explorer.arq.fyi/models/#d349f80a87a9b5a3caec41744387061c9b242cfc4e0dabb55786961ee425adbe) · [Reply](https://explorer.arq.fyi/models/#d34476dc02b161491f375bb0c5120d82bfcb06751e93a35f4dabf8044f0f01fb)

### Historical public test ledgers

The following measurements and setup notes describe the earlier comparison
experiment. They are separate from current regular chat and mainnet receipts.

The separate staging form starts blank. The user must explicitly agree to publish a question. The browser sends only that question, a fresh 128-bit request identifier, the intended staging chain and consent version. It saves the identifier in tab storage to resume observation after reload. Anyone who has the identifier can retrieve the run. Anyone can download numbered public certificates. Prompts and token IDs are public. Treat publication as permanent even if a test ledger is retired.

The original weights and CPU runtimes come from [the comparison runs](../compare/). Each server reconstructs the GGUF from the signed test archive at startup. Four staging validators on one machine execute each step and certify the result. These operators share a host. The public test uses no ARQ mainnet accounts, mainnet certificates, bridge funds or wallet approval.

Each staging question uses the existing fixture sender and a single test transfer per block. The first step opens a 120-token request. Five resume steps extend it in chunks of 20 tokens. Each model admits one active request. The service limits starts to 96 per rolling day per staging ledger, stops accepting new requests below 40 GiB free disk and halts after ambiguous commit errors. It rejects divergent tips or preexisting work at the next height. Investigate partial rounds before restarting. Never delete signer journals or create a second writer. Test answers have a fixed budget and may end mid-sentence. Timing depends on CPU load.

## Check the public test runs

From the repository root with the EVM Node dependencies installed, run

```sh
node evm/verify-studio.mjs gemma 9af35607702218ace635815ad3c07d6a dff3539b452a423f8a17053fb87aeb4e
node evm/verify-studio.mjs phi 879acb62310ba09fbcfe7561ffd2d46c 448f12d7b3174a97ae43521b8e178722
```

The public key files contain only voter policies and Category 5 public keys. The first published run follows the [recorded height 144](../dual/). The verifier checks chain identity, parent continuity, signed transaction digests, request IDs, cursors, four ML-DSA-65 precommits, and four pairs of ML-DSA-87 and SLH-DSA-SHAKE-256s signatures per block. Decoded text and displayed token metadata still rely on the service. Independent inference verification requires replaying the state transition with the corresponding model and tokenizer. For a run starting after height 145 in isolation, the first parent comes from that run's metadata.

On 14 December 2026 both ledgers advanced from 144 to 156. The second question on each was submitted through a browser and resumed after a refresh without a second submission. All 24 certificates passed, with 96 Category 5 vote pairs. Recorded work on individual blocks ranged from 2.0048 to 4.5584 seconds. This measurement excludes the wait between five-second target slots.

## Components

- `install.sh` installs a copy of the pinned regular chat model and runtime on an existing comparison host. Each proxy pins its upstream TLS certificate. The private key stays on that host. Rotate the internal certificates before their two-year expiry.
- `stage.sh` continues an existing staging ledger with the [priority test](../dual/) modules already installed. It requires private network isolation and a dedicated local Unix socket. Check the ledger and the proxy before enabling automatic startup with `enable.sh`.
- `build.py OUTPUT_DIR GEMMA_IP PHI_IP` generates both sites and an nginx configuration. `publish.sh` expects a provisioned web proxy with the matching DNS names, HTTPS certificate and pinned upstream public certificates. Keep generated server configuration and private material out of the release.
- `ledger.py` manages the staging writer. `chat.py` forwards only the fixed staging operations while keeping general inference separate. Neither API exposes arbitrary wallet, signer or file operations.

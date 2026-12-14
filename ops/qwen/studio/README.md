# ARQ Studio

| Model | Regular server chat | Public staging |
| --- | --- | --- |
| Gemma 3 4B IT | [Chat](https://gemma.arq.fyi/) | [Publish a question](https://gemma.arq.fyi/onchain.html) |
| Phi-4 Mini Instruct | [Chat](https://phi.arq.fyi/) | [Publish a question](https://phi.arq.fyi/onchain.html) |

Each model has a separate host, public staging ledger and chat history. The user interface lives in [sites/studio](../../../sites/studio). Regular chat runs on one CPU model with two concurrent slots, a four-core quota and 384 output tokens per turn. It streams through the ARQ web proxy over TLS. The gateway limits message sizes and permits up to four prior exchanges. The browser keeps up to 20 chats in session storage. Closing a tab may leave a copy in browser session restoration. Clear history before leaving a shared browser.

## Consent and scope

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

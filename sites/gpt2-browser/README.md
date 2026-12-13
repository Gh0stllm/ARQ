# ARQ explorer AI

[Live studio](https://explorer.arq.fyi/#ai) and [confirmed output](https://explorer.arq.fyi/#ai/runs/59260) use different execution paths.

The free studio runs in a dedicated browser worker. The Wasm build compiles the same fixed-point transformer source as the validator and keeps the key/value cache for each prompt in memory. It checks the recovered image against the pinned SHA3-256 before accepting any tokens. The worker fetches fixed model URLs and never sends prompt contents to an API. The web origin and browser must be trusted. No signing key or network fee is required.

Studio generation samples the top 32 tokens with a 0.75 temperature, a 0.90 cumulative probability threshold within those candidates, and a 0.85 logit penalty for tokens in the last 48 positions. One step through the UI stops at punctuation, end of text, or 96 new tokens. Continue resumes the cache up to 256 total tokens. This is experimental text completion. Longer inputs and low-memory phones can be slow.

Confirmed runs read native GPT-2 calls through the public explorer RPC. The display checks the chain, action, recipient, reported seats and wire layout. For 59260 it also compares the transaction ID, input, output and commitment to the published reference. The replay animates recorded IDs. It trusts the explorer for the block and does not independently verify validator signatures in the browser. The picker starts with the first known run and adds runs seen by the live block feed. A specific height can be opened at `#ai/runs/<height>`.

## Rebuild and check

From the repository root, install the Rust wasm32-unknown-unknown target, Python 3 and Node 22+. Obtain the pinned [GPT-2 tokenizer](https://huggingface.co/openai-community/gpt2/blob/607a30d783dfa663caf39e06633721c8d4cfcd7e/tokenizer.json). The packager checks both input hashes.

```sh
python3 contracts/gpt2-archive/recover.py weights.bin
python3 sites/gpt2-browser/package.py weights.bin tokenizer.json
node sites/gpt2-browser/check.mjs
```

The script writes generated files under sites/explorer/ai. The model is split by original weight block for parallel downloads and immutable caching. Serve sites/explorer over HTTPS with the existing explorer assets and API redirects. The block explorer must serve the binary files unmodified. The mainnet publisher policy, token limit and consensus software are unchanged.

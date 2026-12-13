# Qwen receipt verifier · ARQ mainnet

This page runs locally. Choose **Download signed receipt** on a Qwen answer and open that JSON in the viewer. The default build does not request a network lookup. No conversation or certificate leaves the page.

1. Recreate the signed request and answer hashes. Check the pinned model and runtime identifiers, four distinct AI public key pairs, and all eight ML-DSA-87 and SLH-DSA-SHAKE-256s signatures. The keys are supplied in the file. This verifies internal consistency and does not establish the operator’s identity.
2. Reconstruct the ordered Merkle branch and bind the receipt index and count. The included example uses a public test question, the original AI certificate and the recorded root of [staging block 6](../../../ops/qwen/anchor/shared/trial.jsonl). Its mainnet indicator stays off.
3. The separate mainnet verifier can check the small native payment format with a pinned ARQ roster. It requires three or four distinct validator pairs signing the same statement, which binds the height, round, parent, exact proposal hash, state root, gas and success. An unrelated signed block cannot prove membership. It does not query or replay the entire chain.

## Build and test

Use the pinned Node dependencies in evm and ops/rabby and Python 3.11 or newer. Run from the repository root.

```sh
npm ci --prefix evm
npm ci --prefix ops/rabby
node sites/explorer/qwen/build.cjs
node sites/explorer/qwen/offline.cjs /tmp/ARQ-Qwen-receipts.html
node --test evm/qwen-receipt.test.mjs
```

For the additional mainnet certificate test, save [the public certificate at height 60896](https://explorer.arq.fyi/v1/blocks/60896/finality/certificate.bin) and set ARQ_PUBLIC_CERT to that path when running the tests. It checks the roster and signatures, then rejects a changed body, altered votes, incorrect height, incorrect keys and an unrelated receipt path.

The optional web build flag `--lookup` depends on an index at `/v1/qwen/<receipt hash>` returning height, count, zero-based index and siblings as ordered 32-byte hex hashes. The hosted build uses this flag. Opening a receipt link looks up its hash automatically. Importing the signed file also checks the private answer locally. The candidate path is untrusted until verified against the signed certificate from `/v1/blocks/<height>/finality/certificate.bin`. See the [live proof and measurements](../../../ops/qwen/anchor/mainnet/).

# ARQ EVM beta

[GH0ST Wallet](https://wallet.arq.fyi/evm/) connects to Rabby. Add the following custom network if the wallet asks for details.

| Setting | Value |
| --- | --- |
| Network | ARQ EVM |
| Chain ID | 1095913729 (0x41525101) |
| RPC | https://rpc.arq.fyi |
| Currency | wGH0ST |
| EVM decimals | 18 |
| Native explorer | https://explorer.arq.fyi/ |

Open [the RPC page](https://rpc.arq.fyi) to copy the URL and check the latest height. Wallets can POST JSON-RPC to the same URL. To update an existing ARQ EVM entry in Rabby, edit its RPC URL and keep its chain ID. The existing https://arq.fyi/rpc endpoint remains available.

ARQ Watch (0x415251) is a separate read-only projection. Never send money to a Watch alias. The staging network (0x41525105) has a different signing domain.

## What secures a payment?

Each EVM transaction takes one native block slot. The validators use the existing ARQ chain, five-second target and native certificate format. Each signs the parent, body digest, resulting root and gas. The root includes the EVM state and a SHA3-256 digest of the latest EVM receipt. Finality requires at least three of four validator seats signing with both ML-DSA-87 and SLH-DSA-SHAKE-256s. All four currently share one host.

A standard Rabby address authorizes spending with secp256k1. Its owner does **not** have post-quantum spending protection. A protected account additionally requires both post-quantum signatures on every transaction. For enrollment, sign a zero-value call to 0x41525101000000000000000000000000000000fd with both public keys concatenated (2592 + 64 bytes) and provide proof of possession over that transaction. Submit with `arq_sendProtectedTransaction(raw, proof)`. The proof concatenates 4627 and 29792 signature bytes. The message is SHA3-256 over the ASCII domain ARQ_EVM_APPROVAL_V1, native chain ID, 20-byte sender and signed transaction hash. Both signatures also use the domain as context. Enrollment is permanent. Keep recoverable copies of all three keys. The Rabby web flow supports standard accounts and checks `arq_accountPolicy` before sending.

## Balances and fees

The fast reserve credits the 32-byte ARQ recipient formed by ASCII `ARQ-EVM-0001` followed by the 20-byte EVM address. One native base unit equals 10^9 EVM units. All balances must resolve to whole nano-wGH0ST. The validator checks the reserve supply against balances plus accumulated fees before committing. No trial funding is accepted. An EVM payment costs one nano-wGH0ST per gas, including reverted calls. A standard transfer uses 21,000 gas. Native ARQ transfers keep their existing fee schedule.

Funding is for directly controlled accounts only. Verify the full deposit destination and escrow in Rabby. The Robinhood side charges ETH. The credit service checks ten successor blocks and designated provider agreement. A deeper upstream reorganization remains a risk. Never assume that a deployed smart wallet has the same owner on another chain.

A value transfer to 0x41525101000000000000000000000000000000ff with the full 32-byte registered native account ID as calldata credits that ARQ account. This is an internal balance move. A Robinhood withdrawal still requires a separate native burn and bridge settlement.

## Implementation bounds

The beta uses Shanghai rules, legacy EIP-155 and type 2 envelopes, one transaction per block, a 60,000-byte envelope, 2 million gas and an 8 MB EVM state limit. Native roots identify blocks. Timestamps follow a deterministic five-second schedule. BLOCKHASH history only covers parents recorded by EVM execution. Historical state, Ethereum trie proofs, traces, arbitrary precision below a nano-wGH0ST and full Ethereum RPC parity are unavailable. Log queries are limited to 128 blocks. Treat this build as experimental.

Build the node and validator together with `cargo build --release --locked -p arq-local-validator -p arq-node --features arq-local-validator/evm-mainnet --bins`. The public snapshot reader also needs the feature. Install the RPC, publisher, admission and watch reader together. Once an EVM block is committed, older binaries cannot parse the new snapshot extension.

For the disposable restart test, install dependencies with `npm ci --prefix evm`, set ARQ_TEST_SNAPSHOT to a read-only public snapshot directory and ARQ_TEST_VECTORS to an empty scratch directory. Run `node evm/live-fixtures.mjs "$ARQ_TEST_VECTORS"` followed by `cargo test --release --locked -p arq-state --features evm-mainnet live_roundtrip -- --ignored`. Never use a validator data directory for test vectors.

The wallet build uses esbuild from `ops/rabby` and ethers from `evm`. Run `node evm/wallet/build.cjs /path/to/clean/gh0st-web-dist` after building the dashboard. The script appends same-origin RPC routes, adds the script integrity hash and writes the separate /evm/ page. The mock browser test requires playwright-core, TEST_EOA and a funded Robinhood account with existing allowance. It intercepts signing and never broadcasts.

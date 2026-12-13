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

A value transfer to 0x41525101000000000000000000000000000000ff with the full 32-byte registered native account ID as calldata credits that ARQ account. This is an internal balance move. For the same-address Robinhood route, use the [hosted wallet](https://wallet.arq.fyi/evm/#return) or [bridge](https://bridge.arq.fyi/evm/#return).

## Returning to the same address

The top-level gateway at `0x41525101000000000000000000000000000000fc` requires an exact 7,248-byte payload. The ASCII header `ARQ1` precedes canonical standard base64 of the ML-DSA-65 public key (1,952 bytes) and signed WrappedBurn envelope (3,481 bytes). The envelope names the fast reserve escrow. Its sender is the ARQ EVM mapping of the caller, recipient is the same 20 bytes as the caller, and nonce matches the signed EVM nonce. The one-use key alone has no spending authority. The owner signs the full payload under the existing standard or protected policy. Do not send a simple transfer to this address.

From block 57,033, the hosted bridge and wallet request a single EIP-712 `ReturnToRobinhood` signature on the ARQ side. No desktop helper is required. The domain fixes the network, gateway and version. The signed fields include the payout, total debit, recipient, chain 4663, exact fees, nonce, expiry and call hash. The UI requests a 36-block window. Validators reject expired authorizations and deadlines more than 60 blocks ahead. The EVM nonce and native burn state prevent replay, including across the two supported formats. Protected accounts still require both post-quantum approvals and cannot use this standard-account shortcut.

The raw ARQ envelope is `0x7e || lastHeightBE64 || ARQ1-call[7248] || r[32] || s[32] || v[1]`, with low s and v equal to 27 or 28. Submit once with `arq_sendReturn`. The lookup hash is Keccak-256 of these bytes. On uncertain transport, track the hash. Never sign a replacement while a submission is pending. Read requests can switch between the public domain and a hosted route to the origin. Both rely on the same validator host.

EVM gas is exactly 136,968 units. Validators derive the limit and the 1 gwei price from the signed terms. The legacy raw EVM path remains available for applications providing an exact gas limit. The call value is the return amount plus 5,981 native gas units multiplied by 10^9. Validators persist the exact authorization in the state root. Only one return can await its burn. The producer submits the native envelope under the existing lock, including after restart. The burn consumes the pending authorization and escrowed value, accounts for fees and reduces supply. A second certificate authorizes the reserve payout process. The relayer can be delayed. An advance requires reserve liquidity and is distinct from later settlement.

Run `NODE_PATH=$PWD/evm/node_modules ops/rabby/node_modules/.bin/esbuild evm/return-fixtures.mjs --bundle --platform=node --format=esm --outfile=/tmp/arq-return-test.mjs` in a development checkout. Use a fresh temporary folder for ARQ_TEST_VECTORS, then `node /tmp/arq-return-test.mjs "$ARQ_TEST_VECTORS"`. Set ARQ_TEST_SNAPSHOT to a copy of the public snapshot directory from height 54972 or later and run `cargo test --locked --release -p arq-state --features evm-mainnet --lib return_roundtrip -- --ignored`. This test uses disposable addresses and no mainnet broadcast.

The hosted standard-account route checks code on both chains and rejects contracts. Its receiver is always the connected address. On the funding path, approval is a separate exact-amount request when the current allowance is too small. The approval and deposit must each be reviewed. The relay monitors committed native burns independently of the tab.

## Rabby deposit review, 13 December 2026

A later 1 GH0ST run took **87 seconds** from Robinhood approval (137,024,830) to payout (137,025,578). The wallet stopped at its allowance check. A separate read verified the exact approval and unused deposit nonce. Resuming took 44.8 seconds on the wallet timer, which excludes the initial attempt. The deposit (137,025,281) to payout interval was 33 seconds.

The individual recipient warning was acknowledged 1.23 seconds after opening the raw deposit review. The full destination was verified before and after that action. The read-only label matcher in `ops/rabby/review` is for testing. It does not sign, change Rabby settings or run in the hosted wallet.

ARQ credited 1 wGH0ST at block 58,919, recorded the [typed return](https://explorer.arq.fyi/#evm/0x556f37a6587bc5c5673bbc6b6c5cd4945609668e7a80bb7e4497e8f90b29b7c5) at 58,922 and burned at 58,923. All four seats passed both signature checks at each height. The [reserve advance](https://wallet.arq.fyi/evm/payouts/3f73d00066f28af8e603b75d79546cc4735cf1728c23f6f3d47f7c4044fc7d1c.json) delivered 0.999857051 GH0ST. Final proof settlement was outside this measurement.

After this run the wallet gained a separate approval event check. If the wallet provider still reports the previous allowance, it polls at 450 ms intervals up to nine more times. A different amount stops the flow. This check never sends another approval.

## Sequential round trip, 13 December 2026

The hosted wallet returned 0.999857051 GH0ST from a 1 GH0ST deposit. Robinhood recorded **63 seconds from approval to payout**, three seconds over the 60-second target. The browser displayed 73.8 seconds from Start through delivery.

| Robinhood event | Block | Seconds since approval |
| --- | ---: | ---: |
| Exact approval | 136,957,887 | 0 |
| Deposit | 136,958,128 | 30 |
| Reserve payout | 136,958,419 | 63 |

The first interval includes a pause in the test driver while it located Rabby’s individual address alert. The full 32-byte destination was checked again before signing. The 33 seconds after deposit include credit, return review, burn and payout. These measurements cover the reserve advance. Final proof settlement was outside the test.

ARQ credited 1 wGH0ST at block 57,289, recorded the [typed return](https://explorer.arq.fyi/#evm/0xc168de60bbb7b1fa0bd938ae6033a408a8e7c4220fe81e971c63bc6e8e960a8f) at 57,292 and burned at 57,293. Both signature schemes verified for all four validator seats at each height. The signed gas limit and actual gas used were both 136,968. The [payout](https://wallet.arq.fyi/evm/payouts/caa7519c774593f4804810c86bd3a5ec0b08a77a178f0c275ebb77a8071f24b4.json) matched the signed recipient and amount. The remaining allowance and wGH0ST balance were zero.

## Hosted typed return, 13 December 2026

ARQ block 57,162 credited 1 wGH0ST. The [type 0x7e authorization](https://explorer.arq.fyi/#evm/0xe5522d6c1385a2cbbe830f0af720819b04016c2a1a473b8112788a5639a05534) landed at 57,175, and the native burn at 57,176. All four seats passed both signature checks at all three heights. The [reserve payout](https://wallet.arq.fyi/evm/payouts/ff058dea6c1c8b8e0e291fdd228bf8e795c8a4f2dad0eff667b47e887208fdfc.json) delivered 0.999857051 GH0ST. The signed gas limit and receipt gas used were both 136,968. No external gas editor was involved.

Robinhood block timestamps measured 272 seconds from approval and 82 seconds from deposit to payout. The interval from the ARQ credit proposal to the return proposal was 65 seconds. The hosted flow now offers an optional round trip that opens each wallet review after checking the preceding receipt. Approval is skipped if the allowance suffices. Each signature remains a separate wallet decision. Its browser timer includes wallet interaction and the final balance refresh. The new sequence has a simulated browser test in `evm/wallet/round-test.cjs`. No sub-minute mainnet result is claimed.

## Earlier mainnet timing sample, 13 December 2026

The [return transaction](https://explorer.arq.fyi/#evm/0x7db87e02e4b546b0cd6ba5f8f0e54db03489381ca5e0fe56766d25e77b43b2be) used the macOS gas helper. Rabby initially set 205,452 gas. Both the signed limit and actual use were 136,968 gas at 1 gwei. The 1 GH0ST deposit funded 0.000142949 wGH0ST in total fees and a 0.999857051 GH0ST reserve payout. The credit, authorization and burn were certified at ARQ heights 56,769, 56,853 and 56,854. All four seats passed both signature checks at each height.

Robinhood recorded 438 seconds between deposit and payout blocks. This exceeded the 60-second target. A direct RPC timeout required a switch to the hosted wallet RPC. During the retry, the helper stopped on duplicate accessibility references and was corrected to distinguish references to the same button from different buttons. The wallet displayed delivery 15.2 seconds after the final Rabby confirmation. That interval excludes review and retries. The measured payout was an advance from the reserve. Later proof settlement was not measured.

## Implementation bounds

The beta uses Shanghai rules, legacy EIP-155 and type 2 envelopes, one transaction per block, a 60,000-byte envelope, 2 million gas and an 8 MB EVM state limit. Native roots identify blocks. Timestamps follow a deterministic five-second schedule. BLOCKHASH history only covers parents recorded by EVM execution. Historical state, Ethereum trie proofs, traces, arbitrary precision below a nano-wGH0ST and full Ethereum RPC parity are unavailable. Log queries are limited to 128 blocks. Treat this build as experimental.

Build the node and validator together with `cargo build --release --locked -p arq-local-validator -p arq-node --features arq-local-validator/evm-mainnet --bins`. The public snapshot reader also needs the feature. Install the RPC, publisher, admission and watch reader together. Once an EVM block is committed, older binaries cannot parse the new snapshot extension.

For the disposable restart test, install dependencies with `npm ci --prefix evm`, set ARQ_TEST_SNAPSHOT to a read-only public snapshot directory and ARQ_TEST_VECTORS to an empty scratch directory. Run `node evm/live-fixtures.mjs "$ARQ_TEST_VECTORS"` followed by `cargo test --release --locked -p arq-state --features evm-mainnet live_roundtrip -- --ignored`. Never use a validator data directory for test vectors.

The wallet build uses esbuild from `ops/rabby` and ethers from `evm`. Run `node evm/wallet/build.cjs /path/to/clean/gh0st-web-dist` after building the dashboard. The script appends same-origin RPC routes, adds the script integrity hash and writes the separate /evm/ page. The mock browser test requires playwright-core, TEST_EOA and a funded Robinhood account with existing allowance. It intercepts signing and never broadcasts.

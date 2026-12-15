# ARQ Launchpad and DEX

The default build shows the pending Luma launch, its logo, proposed terms and the actual ARQ block height. It contains no sample pairs, fabricated balances or trading controls. LUMA is a proposed ARQ EVM token. The logo is a website asset and cannot authenticate a contract. Only associate it with the verified deployment after checking the certified launch and the factory registry.

## Design under test

* A launch creates one fixed-supply ERC-20 market with nine decimals. All one billion tokens start in inventory. There is no creator mint, owner withdrawal, external token hook, initial deposit or LP token.
* Buyers pay wGH0ST. Sellers return their own tokens directly to the same contract. Trading needs no unlimited approval. Transfers, approvals, delegated transfers and swaps are restricted to enrolled accounts. Approval amounts can be revoked.
* In base units let x equal the tracked reserve plus 1,000 times 10^9, and y equal the inventory. For input a the buy output is floor(y × 997a / (1000x + 997a)). For a sale swap x and y. The fee stays in the curve. The virtual offset is neither a balance nor a withdrawal right. Sales cannot exceed the tracked reserve. Tiny outputs round down and revert at zero. Residual funds can remain locked even after every holder sells.
* The deployed EVM handles wGH0ST value in 18-decimal units but enforces whole nano-wGH0ST. Trade quantities and events use nine decimals in both directions. Every trade requires an explicit positive minimum and an inclusive last block. Price movement and transaction ordering remain risks.
* The wallet preparation helper is read-only. It requires an independently pinned factory and checks both bytecode hashes, the selected pair, the protection policy, the output floor and the balance. Use a trusted node. It cannot establish finality from an RPC response. The deployment path creates unsigned data only.

## Protection boundary

The policy precompile at 0x41525101000000000000000000000000000000fb returns a 32-byte 1 only for a registered account supplied as a zero-padded ABI address. It reads the same state as the validator. ARQ checks secp256k1 plus both ML-DSA-87 and SLH-DSA-SHAKE-256s before executing a protected transaction. Contracts reject empty results and ordinary accounts. The check does not authenticate a website, a bridge, or control of an account before enrollment.

The policy check activated at block 93,200. See the [validator rollout record](../../ops/failover/market-rollout.json) for certificate checks and block intervals. The 1,900,000 fixture height is unrelated to activation. No production factory address has been selected. See [the review and residual risks](AUDIT.md). The dedicated GH0ST signer verifies recovery before enrollment and accepts typed market requests from the web apps. The EVM state currently has an 8 MB serialized limit. Each market stores bytecode and holder slots. Unlimited public launches need a capacity plan. Registration, deployment and trades would each require separate gas and live authorization.

## Reproduce

From the repository root with the pinned Rust toolchain and Node 24 installed, run the following commands.

~~~sh
npm ci --prefix evm
cargo test --locked -p arq-evm --lib
node evm/markets/tests/market.mjs
node evm/markets/tests/keys.mjs
node evm/markets/tests/prepare.mjs
node evm/markets/tests/execute.mjs
node evm/markets/build.mjs /tmp/arq-preview
~~~

The execution test compiles for Shanghai with solc 0.8.30. It generates disposable keys in memory and pipes transactions into the actual ARQ EVM executor with a distinct native chain commitment. It checks enrollment, rejection before activation, deployment, issuance, buys, sells, protected-only access, both signature failures, replay, minimum output, deadline, inventory and conservation including fees. No RPC transaction is submitted. The pricing test runs 1,000 sequences of 50 trades and full exits in JavaScript. These are correctness checks, not a network throughput measurement.

The build creates separate launch and dex publish directories. Pass --custom after both custom domains have working HTTPS to switch cross-links to launch.arq.fyi and dex.arq.fyi.

## Release procedure

Build with --fixture --custom only for isolated UI testing with a simulated RPC. Never publish that build. The --mainnet --custom build refuses to run until release.mjs pins a verified factory. Verify the deployment receipt, certificate, creator, chain, runtime hashes and network enrollment policy before updating the pin. Rebuild the signer and both sites together. The sites hand typed requests to signer.arq.fyi. They cannot sign. The signer regenerates calldata independently. Keep approval, funding, enrollment, deployment and any actual launches separate.

The browser bundles use esbuild from the wallet checkout, or the absolute module directory in ARQ_ESBUILD. Build the protected signer from a full GH0ST signer build so its existing CSP and certificate redirect are preserved.

After the authorized deployment, run `node verify-deployment.mjs 0x…` with the EVM transaction hash. The check recomputes the address, checks the signed creation data in a certified ARQ block, tests protected status, and compares the runtime with the local compiler output. It performs no signing or submission. Verify contract and account state against your own validator before changing the release pin.

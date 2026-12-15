# ARQ Launchpad and DEX

[LUMA V2 on Launchpad](https://launch.arq.fyi/#0xdDad1351b9AD47bAD524dcD74B5CF73a935b7725) · [Trade LUMA / wGH0ST](https://dex.arq.fyi/#0xdDad1351b9AD47bAD524dcD74B5CF73a935b7725) · [Deployment at block 94,377](https://explorer.arq.fyi/#evm/0xdeda6b516b08d382e817051097ba52f0d5e4c6c366048cc93fdb0174935745c6)

| ARQ mainnet | Contract | Verification record |
| --- | --- | --- |
| Launchpad | `0x37aacbBd758CEa4C92b6C0B3305B1b87A2C2cdaF` | [Factory creation](deployment.json) |
| LUMA V2 | `0xdDad1351b9AD47bAD524dcD74B5CF73a935b7725` | [Funded creation](luma-v2.json) |
| Legacy LUMA | `0x984a95161b94b2A2a7374c278c32b61B2b027Dc4` | [Issuance](luma.json) |

The V2 constructor paired the full 1,000,000,000 LUMA with 10,000 real wGH0ST. It issued no tokens or LP shares to the creator. V2 has no reserve cap, virtual offset or owner withdrawal. The starting marginal price was 10 wGH0ST per million LUMA before the 0.30% pool fee. Prices and reserve balances change with trading. An enrolled protected account is required.

The original factory still maps LUMA to the legacy address. It remains callable directly. The official apps verify that mapping and then check the separately pinned V2 address, runtime, predecessor and seed. The two contracts have separate token balances. The legacy address is read-only in these apps. Verify the address even if the ticker and [logo](web/luma.png) match.

## Launch a token

1. Open [Create token](https://launch.arq.fyi/#launch), enter a name and check the suggested ticker. Change it if needed. The symbol remains available to others until the transaction lands.
2. Continue in GH0ST Wallet. A funded, enrolled account goes directly to the fee review. Check the name, ticker, destination, maximum fee and expiry before signing once with a passkey. Editing the token returns the draft to the form.

New accounts still need a passkey, a checked recovery backup, separate enrollment and funding. Send only the enrollment allowance until protection is confirmed. Use your regular wallet for bridging and then transfer wGH0ST on ARQ EVM. The wallet shows the gap to the fee budget. It never initiates a funding transfer by itself.

The signer checks the committee certificate and signed transaction body, then uses the RPC receipt and registry to check the launch event, initial supply and market runtime. A confirmed launch links to its card and DEX pair. A pending transaction blocks another submission.

Run `node evm/markets/tests/launch-flow.mjs <markets-build> <signer-build>` with Playwright and Chromium installed to test the form and protected review with intercepted requests and no signing keys.

## Launch directory

[All launches](https://launch.arq.fyi/#board) reads the pinned factory registry, validates each market runtime and symbol mapping and displays the newest launches first. The board checks for changes every 15 seconds while visible. A delayed update leaves the last successful block on screen. The board makes read-only calls. Trades open the corresponding DEX pair.

* LUMA V2 shows the circulating fraction. Its marginal price per million tokens is 1,000,000 × reserve / inventory in whole units. The chart range adjusts with liquidity.
* For standard factory markets, reserve progress divides the tracked reserve by the 10 wGH0ST cap. It falls on sells. The 1,000 wGH0ST offset is excluded. At the cap the market accepts no further purchases until a sale creates room.
* The standard factory curve plots indicative marginal wGH0ST per million tokens before fees. At reserve r, the price is 1,000,000 × (1,000 + r)² / k with k evaluated from current inventory and virtual plus real reserve, in whole units. Fees and rounding change k on every trade. The chart is unsuitable as an executable quote.
* The Trades view uses the actual input and output from Trade events over the latest 128 blocks. It leaves empty history blank and renders one fill as a single point. The current RPC limits log ranges to 128 blocks.

Run `node evm/markets/tests/curve.mjs` to check the pricing and reserve boundary cases. With Playwright and Chromium available, pass the output folder of a --mainnet --custom build to `node evm/markets/tests/board.mjs` to test the directory with eight isolated markets. This test intercepts all network requests.

## Standard factory market design

* A launch creates one fixed-supply ERC-20 market with nine decimals. All one billion tokens start in inventory. There is no creator mint, owner withdrawal, external token hook, initial deposit or LP token.
* Buyers pay wGH0ST. Sellers return their own tokens directly to the same contract. Trading needs no unlimited approval. Transfers, approvals, delegated transfers and swaps are restricted to enrolled accounts. Approval amounts can be revoked.
* In base units let x equal the tracked reserve plus 1,000 times 10^9, and y equal the inventory. For input a the buy output is floor(y × 997a / (1000x + 997a)). For a sale swap x and y. The fee stays in the curve. The virtual offset is neither a balance nor a withdrawal right. Sales cannot exceed the tracked reserve. Tiny outputs round down and revert at zero. Residual funds can remain locked even after every holder sells.
* The deployed EVM handles wGH0ST value in 18-decimal units but enforces whole nano-wGH0ST. Trade quantities and events use nine decimals in both directions. Every trade requires an explicit positive minimum and an inclusive last block. Price movement and transaction ordering remain risks.
* The wallet preparation helper is read-only. It requires an independently pinned factory and checks both bytecode hashes, the selected pair, the protection policy, the output floor and the balance. Use a trusted node. It cannot establish finality from an RPC response. The deployment path creates unsigned data only.

## Protection boundary

The policy precompile at 0x41525101000000000000000000000000000000fb returns a 32-byte 1 only for a registered account supplied as a zero-padded ABI address. It reads the same state as the validator. ARQ checks secp256k1 plus both ML-DSA-87 and SLH-DSA-SHAKE-256s before executing a protected transaction. Contracts reject empty results and ordinary accounts. The check does not authenticate a website, a bridge, or control of an account before enrollment.

The policy check activated at block 93,200. See the [validator rollout record](../../ops/failover/market-rollout.json) for certificate checks and block intervals. The 1,900,000 fixture height is unrelated to activation. See [the review and residual risks](AUDIT.md). The dedicated GH0ST signer verifies recovery before enrollment and accepts typed market requests from the web apps. The EVM state currently has an 8 MB serialized limit. Each market stores bytecode and holder slots. Unlimited public launches need a capacity plan. Registration, deployment and trades would each require separate gas and live authorization.

## Reproduce

From the repository root with the pinned Rust toolchain and Node 24 installed, run the following commands.

~~~sh
npm ci --prefix evm
cargo test --locked -p arq-evm --lib
node evm/markets/tests/market.mjs
node evm/markets/tests/funded.mjs
node evm/markets/verify-funded.mjs 0xdeda6b516b08d382e817051097ba52f0d5e4c6c366048cc93fdb0174935745c6
node evm/markets/tests/keys.mjs
node evm/markets/tests/prepare.mjs
node evm/markets/tests/execute.mjs
node evm/markets/build.mjs /tmp/arq-preview
~~~

The execution test compiles for Shanghai with solc 0.8.30. It generates disposable keys in memory and pipes transactions into the actual ARQ EVM executor with a distinct native chain commitment. It checks enrollment, rejection before activation, deployment, issuance, buys, sells, protected-only access, both signature failures, replay, minimum output, deadline, inventory and conservation including fees. No RPC transaction is submitted. The pricing test runs 1,000 sequences of 50 trades and full exits in JavaScript. These are correctness checks, not a network throughput measurement.

The default build is a prelaunch page. Use --mainnet --custom for the live launch and dex publish directories. Pass --custom after both custom domains have working HTTPS to switch cross-links to launch.arq.fyi and dex.arq.fyi.

## Release procedure

Build with --fixture --custom only for isolated UI testing with a simulated RPC. Never publish that build. The --mainnet --custom build refuses to run until release.mjs pins a verified factory. Verify the deployment receipt, certificate, creator, chain, runtime hashes and network enrollment policy before updating the pin. Rebuild the signer and both sites together. The sites hand typed requests to signer.arq.fyi. They cannot sign. The signer regenerates calldata independently. Keep approval, funding, enrollment, deployment and any actual launches separate.

The browser bundles use esbuild from the wallet checkout, or the absolute module directory in ARQ_ESBUILD. Build the protected signer from a full GH0ST signer build so its existing CSP and certificate redirect are preserved.

After the authorized deployment, run `node verify-deployment.mjs 0x…` with the EVM transaction hash. The check recomputes the address, checks the signed creation data in a certified ARQ block, tests protected status, and compares the runtime with the local compiler output. It performs no signing or submission. Verify contract and account state against your own validator before changing the release pin.

Recheck the first issuance from the repository root with the pinned release files. Both commands are read-only.

~~~sh
node evm/markets/verify-deployment.mjs 0xfa34ef8c506549559c696fcee33eff62de26b66ef68eaeb31c8fa04323a7b6e2
node evm/markets/verify-luma.mjs 0x9eb4284fdf59f6dcdb7684e611befd8faeb63798968a5e32c7a71cf089e24085
~~~

# Protected markets review · 15 December 2026

This is a first-party engineering review of the limited release. Independent review, formal verification and live trade testing remain outstanding. A passing test does not establish that a market or wallet is safe.

## Mainnet checks

The [deployment](deployment.json) and [LUMA launch](luma.json) records identify the certified blocks, transaction hashes, signing seats and deployed runtimes. The launch created the full supply in market inventory. The initial reserve read returned zero wGH0ST. Desktop and mobile layout checks used the mainnet registry and a read-only quote. No purchase or sale was part of launch verification.

## Reproducible build

| Item | Digest |
| --- | --- |
| Markets.sol SHA-256 | `3113937ff29c939f2bac9c07c6c5535ff5aa39c6966124a8f64c2f8ce03a2351` |
| Launchpad runtime Keccak-256 | `0x141d7c192f3e92c5577863641d2844e56234bdb72290427554221b8b9f45c266` |
| Market runtime Keccak-256 | `0xa75f84f632eaab2726e6ed1b40c779496fe15e5feffb628a3f04141f4fc3fa3e` |

Compile with the pinned solc 0.8.30 compiler, Shanghai EVM, via IR, 100 optimizer runs and the source name in compile.mjs. Compare deployed runtime bytes with both hashes. Factory provenance and marketOf are required in addition to a matching token runtime. A standalone copy can have a different name, ticker or inventory.

## Decisions and mitigations

| Area | Result and boundary |
| --- | --- |
| Authorization | The policy query reads registered addresses on chain 0x41525101. The caller must be enrolled. The factory constructor, creation, swaps and token actions reject ordinary accounts. Nonzero approvals, transfers and delegated transfers also check the relevant counterparty. Approval revocation remains possible. |
| Spending | Approval changes require clearing the old nonzero amount. Spending emits an updated allowance. Direct swaps require no allowance. Clearing cannot prevent a spender using its existing permission first. The signer has no arbitrary approval or calldata entry point. |
| Reserves | Only exact nano-wGH0ST buys increase the tracked reserve. Sales pay the caller after token and reserve accounting under the same reentrancy lock. A failed transfer rolls back. Forced funds confer no withdrawal rights. No administrator, sweep, upgrade or issuer share exists. |
| Arithmetic | Inputs are bounded before multiplying. Inventory is at most 10^18 base units and the virtual plus real reserve is at most 1.01 × 10^12. Products used by the quote fit uint256. Output rounds down. Zero output, excessive payouts, invalid precision, expired orders and zero minimums fail. Deadlines cannot exceed 60 blocks. The signer uses 48 blocks for launching and 12 for trading. Trades retain any stricter website floor. |
| Scope | The factory caps issuance at eight markets and each pool caps real reserves at 10 wGH0ST. Other factories or direct deployments are outside these limits. The cap applies to outstanding reserve, not cumulative volume. |
| Wallet | A local passkey PRF unlocks AES-GCM ciphertext. The independently encrypted recovery file needs a separate random 256-bit key. The signer verifies both signatures locally and records the expected transaction and body hashes before sending. Inclusion requires the pinned committee certificate and signed body. Balances, transaction status and code reads still depend on the RPC. An uncertain submission stays pending. Never clear storage merely to rebroadcast. |

## Test record

The isolated ARQ executor used a distinct signing domain and disposable keys. All 29 cases matched expected outcomes. They cover registration, pre-activation refusal, launch, buy, full sale, supply and value conservation including gas, wrong policy, missing or changed signatures, replay, minimums, deadlines, invalid symbols, delegated spending limits, pool capacity and rejection of a ninth launch. Eight pools in this fixture occupied 83,946 bytes of serialized EVM state. One run used 63,352 gas for enrollment, 1,535,769 for factory creation, 917,882 for launch, 81,576 for buying and 59,512 for selling. Gas varies with calldata and state.

The math harness checked 50,000 swaps and 1,000 exits. It tests the underlying curve beyond the pilot size. The executor enforces the actual caps. Wallet tests used a disposable virtual passkey, incorrect recovery key refusal, file verification, a replacement passkey, and an enrollment review without live submission. Mobile website checks used synthetic RPC responses, including altered code refusal.

## Residual risk

* Slots are first come, first served. One participant can fill them. Symbols are unique only in this factory and similar names can mislead. No listing endorsement or liquidity guarantee is implied.
* A 1,000 wGH0ST pricing offset supplies no cash. Fees may remain permanently locked even after every holder sells. Quotes are exposed to ordering, rounding and price changes. Reverted transactions can still consume fees.
* The state size limit covers the entire EVM. New holders, allowances, account registrations and unrelated contracts can exhaust space, potentially preventing exits. Monitor capacity before admitting additional exposure. Market count does not bound holder count.
* A compromised browser, signer origin or extension can access an unlocked account. The new address uses standard EVM protection until enrollment succeeds. Fund only the enrollment allowance first. A passkey alone does not authorize a validator transaction. Bridge custody and ordinary Rabby transfers have separate security assumptions.
* The shared validator administration and three-host topology remain trust dependencies. Protocol signature strength does not remove software bugs or host compromise risk.

Review references include the [Solidity security considerations](https://docs.soliditylang.org/en/latest/security-considerations.html) and [ERC-20 interface](https://eips.ethereum.org/EIPS/eip-20). Protected-only transfers and the allowance reset rule limit compatibility with ordinary ERC-20 clients.

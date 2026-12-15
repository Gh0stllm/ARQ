# One-transaction withdrawals on Robinhood

The guardian [opened the Robinhood escrow](https://robinhoodchain.blockscout.com/tx/0x127effd3206673cecd9636e572756faf5fdd188fb503366e1984d24767e5d9e4) at Robinhood block 138,373,436. The public transfer form is withheld pending a verified mainnet return. See the [two verified credits](../../../../ops/bridge/rollout-79125.json). The guardian [bound the verifier](https://robinhoodchain.blockscout.com/tx/0x3287a91d804cf1b218880765e023a5ba3209f7d803f08e8998c0df9f288c9bd3) at Robinhood block 138,341,736 to [ARQ height 79,125](https://explorer.arq.fyi/#block/79125). The transaction carried zero ETH and charged 0.000002703950368 ETH. Rabby changed the gas settings to a maximum exposure of 0.0000051277314 ETH. At Robinhood block 138,342,153 all twelve memberships matched. The escrow was paused at generation one with no deposits or reserve. An opening simulation passed. No opening transaction was submitted. The expensive Robinhood proof pilot is excluded from this route. The original bridge keeps its own verification rules for deposits, advances and settlement.

The [instant escrow](../../Gh0stInstantLockbox.sol) starts paused. It pays directly from GH0ST deposited in that escrow. An accepted withdrawal consumes the burn ID, decreases backing and pays the exact signed recipient in one Robinhood transaction. There is no reserve advance, reimbursement or later proof job. The route cannot spend balances held in the legacy lockbox or the shared reserve.

## Who can release backing

1. An ARQ validator finalizes a block with a successful wrapped burn. The route uses the twelve-seat epoch and paired Category 5 votes. It accepts only a standalone canonical ML-DSA-65 burn envelope.
2. Each bridge signer independently runs [the local checks](instant.mjs) against a trusted local finalized height, parent and state root. The signer verifies both sets of signatures and requires eight overlapping seats. It extracts the amount, burn ID, destination and escrow from the committed bytes. For an ARQ EVM sender the return address must equal the embedded owner.
3. The signer signs an [EIP-712](https://eips.ethereum.org/EIPS/eip-712) withdrawal with a dedicated Ethereum key. All eight approvals must agree on the route, activation digest, height, root, beneficiary, amount, generation and expiry. The domain binds chain 4663 and the specific verifier. A relayer sorts the signatures and submits one release. Any relayer can submit the same authorization. Only the first successful transaction pays.
4. Robinhood checks eight distinct enrolled ECDSA keys. It trusts their statement about ARQ. It cannot establish that any signer actually checked the certificate. Eight compromised keys could release funds without a real burn. Four keys per host means two compromised hosts are sufficient. Common administrative access can put all three hosts at risk. The Robinhood authorization does not have post-quantum security.

The guardian can pause or reopen deposits and withdrawals. Both actions invalidate prior approvals. The guardian cannot withdraw or change the immutable signer set. The total backing limit and individual and rolling payout limits are in 18-decimal token units. A conservative hourly counter may keep the oldest payments counted for up to one additional hour. If a limit is reached, the release reverts without consuming the burn. Relayers must retry with new signatures after expiration. Losing five signing keys can strand deposits. The guardian cannot recover them.

## Reproduce locally

With the repository dependencies installed in both `evm` and `bridge/robinhood`, run from the repository root.

```sh
node --test bridge/robinhood/evm/epoch/instant.test.mjs bridge/robinhood/evm/epoch/pool.test.mjs
```

The in-memory test generates disposable keys, signs a synthetic burn and verifies a real dual certificate. Mock GH0ST is used on Ganache. It exercises each four-seat omission, rejects seven signatures and altered claims, checks stale approvals and replay, and measures one payout. Separate synthetic threshold approvals test limits and demonstrate the trust placed in the signers. The numbers exclude ARQ block production, inter-server communication, Robinhood inclusion and data charges.

## Live dependencies

Keep the funded route untouched. The prior EVM return path pinned the legacy escrow. The successor implementation verifies the EVM signer against the full alias and selects the reserve from ledger state. Before accepting real deposits, implement separate route accounting, deposit import, wallet selection and return routing with reconciliation of legacy balances. Ensure that only the registered source escrow can back each burn. Use a signed activation record, independently controlled bridge keys and trusted local chain observers. Verify deployment bytecode, roster, epoch, token, limits, generation and available capacity before signing. A relayer must reconcile release logs and token balances across restarts. Exercise host loss, signer recovery, paused returns and limit handling before enabling deposits. A route with immutable keys needs a tested retirement or recovery procedure. The local test provides no live latency guarantee.

## Local result on 14 December 2026

Both tests passed. Eight separate checks of the already signed certificate, ECDSA signing and aggregation took 815 ms in one process. The encoded authorization was 712 bytes. The single simulated release consumed 237,682 gas. The full test suite took 64.4 seconds including fixture generation and contract compilation. Ganache used its JavaScript fallback. This is a local cost sample and excludes network latency.

## Paused deployment on Robinhood

On 14 December 2026 the [deployment transaction](https://robinhoodchain.blockscout.com/tx/0x29cf829ae8bddb2fbad983a8fac999abfd55e47fd5f849a43b620449b8c182ab) created [the instant escrow](https://robinhoodchain.blockscout.com/address/0x06749a7162b0de81ff6d28466b6f58428778A01A) and [its attestation verifier](https://robinhoodchain.blockscout.com/address/0xBf4AB519b1AD966305100921c4B2Fc5E72B0dAe9). No token approval or funding was included. **Do not send funds directly to the escrow.**

At Robinhood height 137,726,397 the receipt was canonical, all twelve member checks passed, both the GH0ST balance and recorded reserve were zero, the deposit nonce was zero, and the escrow was paused. The verifier committed to the proposed ARQ committee and Category 5 roster. Its first height and epoch were unset at deployment. The constructor limits were 10 GH0ST backing, 1 GH0ST per release and 2 GH0ST over a rolling day. The maximum is a limit on deposits, not an allocation from the existing reserve.

The unsigned request specified 2,704,631 gas with a maximum cost of 0.000069999999183954 ETH. The signed transaction specified 3,550,277 gas at a maximum 25,030,000 wei per gas. Its maximum exposure of 0.00008886343331 ETH exceeded the intended 0.00007 ETH ceiling. The receipt charged 0.000047096025696 ETH. The review page cannot enforce fields in a wallet's final broadcast. Use a signer that enforces the maximum on the fully formed transaction for any further capped deployment.

The deployed configuration has a one-time handover step. The guardian must supply eight distinct, sorted bridge approvals binding the escrow, committed roster, first height, parent and epoch. Successful binding leaves the escrow paused. Signing keys must verify a canonical validator handover independently. The escrow alone cannot establish which fork is canonical. Do not bind or enable the route without verifying the chain transition, loss recovery and the route-specific accounting.

The legacy four-seat route is independent. Its proof format cannot accept an arbitrary eight-seat certificate. Before moving production traffic, reconcile legacy credits and outstanding claims, retain legacy receipt verification and ensure a working path for remaining users. Keep the new deposit admission pin disabled until the coordinated validator release. Keep the user-facing bridge paused until admission, signer and release workers have been verified together.

### Guardian review after the handover

`review-opening.mjs` consumes the locally verified boundary, the twelve escrow member addresses, eight or more binding signatures, and the hash of the mined guardian call. It reconstructs the exact binding, checks the sender, contract, zero value, canonical block, ten confirmations and Bound event, and reads the paused escrow and verifier at a single block. It requires the original generation, all twelve memberships, untouched capacity, zero initial balance and the matching first height and epoch. It simulates opening and returns unsigned calldata. It cannot sign, pay gas or enable a bridge.

The caller must independently check service reachability, payment routing and the legacy index before requesting any wallet action. The legacy escrow has no pause switch. A local admission pause cannot prevent someone depositing directly into the old contract. The replacement has no authority over those funds.

### Audit the mined handover

Run the following from the repository root, using the two uncompressed
certificates from your ARQ archive.

```sh
node bridge/robinhood/evm/epoch/check-bound.mjs 79124.bin 79125.bin
```

The [checker](check-bound.mjs) replays the transition with the original and
successor keys. It reads the creation transaction, compares its hash against
the reviewed initialization code, decodes the constructor members and
recovers the eight signed approvals from the mined guardian call. It checks
the exact binding event, membership and deployed epoch. Compare the permanent
fields with the [first audit](mainnet-bound.json). The current status,
generation and balance can change independently of the recorded handover.

Both transaction and typed-data returns commit to the escrow selected by
the wallet. Only the first verified credit into the bound escrow can switch
EVM accounting. It requires no unresolved legacy EVM balance or pending
return. The old fees stay with the old escrow. The scheduler accepted the first new credit at height 87,644.

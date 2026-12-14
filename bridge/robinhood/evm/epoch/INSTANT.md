# One-transaction withdrawals on Robinhood

This is an isolated staging candidate. No funded contract uses it. The expensive Robinhood proof pilot is excluded from this route. The original bridge keeps its own verification rules for deposits, advances and settlement.

The [instant escrow](../../Gh0stInstantLockbox.sol) starts paused. It pays directly from GH0ST deposited in that escrow. An accepted withdrawal consumes the burn ID, decreases backing and pays the exact signed recipient in one Robinhood transaction. There is no reserve advance, reimbursement or later proof job. The route cannot spend balances held in the legacy lockbox or the shared reserve.

## Who can release backing

1. An ARQ validator finalizes a block with a successful wrapped burn. The proposed route uses the twelve-seat epoch and paired Category 5 votes. It accepts only a standalone canonical ML-DSA-65 burn envelope.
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

Keep the funded route untouched. The current EVM return path pins the legacy escrow. Before accepting real deposits, implement separate route accounting, deposit import, wallet selection and return routing with reconciliation of legacy balances. Ensure that only the registered source escrow can back each burn. Use a signed activation record, independently controlled bridge keys and trusted local chain observers. Verify deployment bytecode, roster, epoch, token, limits, generation and available capacity before signing. A relayer must reconcile release logs and token balances across restarts. Exercise host loss, signer recovery, paused returns and limit handling before enabling deposits. A route with immutable keys needs a tested retirement or recovery procedure. The local test provides no live latency guarantee.

## Local result on 14 December 2026

Both tests passed. Eight separate checks of the already signed certificate, ECDSA signing and aggregation took 815 ms in one process. The encoded authorization was 712 bytes. The single simulated release consumed 237,682 gas. The full test suite took 64.4 seconds including fixture generation and contract compilation. Ganache used its JavaScript fallback. This is a local cost sample and excludes network latency.

# Robinhood settlement for a twelve-seat ARQ epoch

The [instant escrow](INSTANT.md) is deployed empty and paused. It is separate from the offline proof verifier and shared reserve experiments below. No production activation height is enrolled.

## Why the existing route stays open

The current fast lockbox has a fixed verifier, treasury and operator. Its verifier accepts the original roster and four seat indices. Neither its deposit backing nor its outstanding advances can be reassigned to a different verifier. A treasury can withdraw unused liquidity up to the current available amount and allocate some of it to a separate pool. An old deposit still requires the old route.

At Robinhood block 137,694,966, the original contract reported 7,999,994.000735745 GH0ST available, 5.999264255 GH0ST in unpaid reimbursements and 6.000005981 GH0ST in deposit backing. The token balance matched available liquidity plus backing. This is a historical observation. Reconcile again before any move. In particular, an outstanding advance records a payout made to a recipient and awaiting reimbursement to the reserve.

## Two separate authorizations

1. For a fast advance, two distinct operator keys sign a typed EIP-712 message binding the chain, pool, route, burn, recipient, units, deadline and route epoch. Any server can submit the two approvals. An advance spends pool liquidity. Compromise of two operators can cause a treasury loss. These Ethereum authorizations do not provide post-quantum security.
2. Releasing deposit backing still requires the enrolled verifier. It counts eight distinct legacy precommits and eight distinct paired ML-DSA-87 and SLH-DSA-SHAKE-256s signatures. A verified burn must match the escrow address and token route. If an advance matches the proof, the lockbox reimburses the pool. Otherwise the proven recipient gets the release. No operator vote can override the burn verifier.

The treasury sets each route's outstanding exposure limit. Lowering it to zero stops new advances while preserving reimbursement. The shared pool has its own 8 million token ceiling. The old and new contracts cannot enforce an aggregate ceiling across each other. A treasury reconciliation must enforce the intended combined budget during migration. The pool cannot retroactively enroll the original immutable lockbox.

## Reproduce

Use the repository's JavaScript dependencies under both `evm` and `bridge/robinhood`. Run the following from the root with Anvil available on PATH.

```sh
node --test evm/epoch-certificate.test.mjs
node bridge/robinhood/evm/epoch/test.mjs
node bridge/robinhood/evm/epoch/settlement.mjs
node bridge/robinhood/evm/epoch/settlement.mjs --shared
```

The settlement scripts start a private Anvil instance using chain ID 4663. They deploy the real verifier code with disposable keys and use a mock token and synthetic signed burn. The tests exercise the EVM side of settlement. No live ARQ wallet, live relayer, mainnet deposit relay or Robinhood transaction participates. Local gas measurements are available for the [single-box run](local-settlement.json) and [shared run](local-shared-settlement.json). The second run used 392 proof calls and one release, consuming 1,586,054,646 gas in total for those calls. One advance used 232,207 gas. Different signing keys and chain execution costs change these numbers.

The read-only preflight takes two public standby exports in seat order. It checks the public hashes, reconciles balances at a single height and estimates gas for withdrawing ten unused tokens and deploying a sample verifier. The sample height is solely for sizing. The script has no signer. These estimates exclude L1 data fees, approval, funding, operator enrollment and later settlement costs.

## Before a live migration

Verify the published roster against the actual validator keys. Choose and authorize the activation parent and first height. Establish the operator policy and limits. Test a real, separately accounted deposit, advance and final release on the successor route. The existing four-seat consensus must continue serving the old route until that verification and reconciliation are complete. A new contract cannot discharge liabilities in the old lockbox. Check that legacy backing remains accessible, including fee balances, and block deposits into a retiring route before closing it. No such closure is performed by these tests.

To check overlapping spending across two enrolled routes run `node --test bridge/robinhood/evm/epoch/pool.test.mjs`. This additional test uses mock burn proofs to isolate treasury accounting. It exercises all three relay submitters, revocation of stale approvals, insufficient shared liquidity, route limits, direct settlement before advance, duplicate IDs and the loss accounting for a wrong advance. Use the separate Anvil settlement command for the cryptographic path.

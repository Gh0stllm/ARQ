# ARQ for Rabby · read-only network

This staging build lets an EVM wallet watch ARQ. It cannot move assets, sign messages, accept approvals or deploy contracts. An Ethereum signature never authorizes an ARQ payment. Use [GH0ST Wallet](https://wallet.arq.fyi/) with the full native address for payments.

## Trust and address rules

* The adapter reads the public snapshot and corresponding block archive. It must recompute the native state root, check the original precommit quorum and verify ML-DSA-87 and SLH-DSA-SHAKE-256s for each distinct Category 5 signer against the pinned mainnet roster.
* A 20-byte display address is derived from the entire 32-byte ARQ account with a chain-specific hash. Never send to a display address. A Rabby account does not acquire control over the underlying account.
* The proposed numeric network ID is 4280913 (0x415251, ASCII ARQ). It identifies this view only. Native ARQ keeps its full chain ID and nine decimals. The adapter scales ARQ balances by 10^9 because Rabby custom networks use eighteen decimal places.
* Local read calls execute a fixed Solidity view in a temporary EVM. No EVM state or transaction is written to ARQ. The wallet trusts the serving endpoint for display. Rabby does not verify ARQ signatures itself.

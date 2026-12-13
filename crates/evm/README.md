# ARQ EVM staging

This isolated validator feature is for disposable networks only. It uses REVM with a separate numeric chain ID, synthetic wGH0ST funding and ARQ's original precommits and Category 5 block signatures. The live ARQ Watch RPC stays read-only.

The trial has two authorization paths. Standard accounts use the Ethereum transaction signature. Protected senders must also supply ML-DSA-87 and SLH-DSA-SHAKE-256s approvals bound to the native chain, sender and transaction. Account policy belongs to the authenticated state. A network client cannot turn it off.

Block security does not make a standard account's private key post-quantum secure. A protected account's transaction checks also do not harden independent signature checks inside third-party contracts, such as ERC-20 permits.

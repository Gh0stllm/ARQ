# Experimental ARQ mining and post-quantum checkpoints

The question is whether ARQ can let miners order transactions while giving a wallet a verifiable boundary beyond which mining power alone cannot reverse a payment. A mined block is provisional. A wallet can treat a payment as certified after it verifies the quorum certificate and the payment's inclusion in the certified history against a trusted genesis and validator roster.

## Mining experiment

Each parent block determines a common mining challenge. The test derives the challenge through dependent SHA3-384 hashes before searching nonces. The work commits to the parent, chain, transaction, resulting ledger state and mining beneficiary. A validator can independently replay the native ARQ transaction and check the work. A certificate identifies one exact history and state. Among eligible histories extending that checkpoint, cumulative work determines the preferred branch.

The sequential step makes the challenge depend on the preceding block. Every miner can share or cache its output for that parent. A miner who privately discovers the parent can start the next challenge early. The nonce search is still an unstructured search to which Grover's algorithm applies. A longer digest alone does not remove that advantage. The test difficulty is deliberately inexpensive.

## What the evidence can establish

A local fork test can demonstrate that a verifier honoring a checkpoint rejects a heavier branch that removes a certified payment. Network-wide safety also requires honest validators to verify the history and avoid signing conflicting checkpoints, durable storage of the last trusted checkpoint, and authentic validator-set updates. With four equal voting keys, two distinct quorums of three share at least two keys. The usual safety assumption permits at most one Byzantine key. With fewer than three participating keys, new checkpoints cannot finalize. Today the four mainnet seats share one host and one failure domain.

The experiment measures neither a quantum miner nor the cost of a real reorganization. It has no mainnet activation height, mining rewards or treasury allocation. Taking this design further requires measuring verification cost and private-parent head starts, testing independent nodes across a partition and restart, and analyzing a specific sequential-work construction under a stated quantum model.

## Reproduce the experiment

From the ARQ repository root, run `cargo test --locked -p arq-consensus --test research_pow`. The fixture uses fresh ML-DSA keys, four equal votes, a checkpoint interval of two blocks, 32 dependent SHA3-384 evaluations and a fixed eight-bit mining target. One block contains one native signed transaction. The case compares a three-block history that redirects a payment to a two-block history that pays the intended recipient. The heavier history wins before certification. After three authentic votes for the payment history, the same verifier selects the certified history and rejects the competing one. Two votes, a duplicated voter and signatures for a different checkpoint all fail. A separate fixed byte vector cross-checks the mining transcript against Python's SHA3-384 implementation.

## Prior work

- Blocki, Lee and Zhou prove sequential-work results in the parallel quantum random-oracle model for specific constructions. Applying those results to a changed puzzle needs a separate argument. [ITC 2021 paper](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ITC.2021.22)
- Aggarwal and colleagues study quantum search advantages in hash-based mining. [Quantum Attacks on Bitcoin](https://doi.org/10.5195/ledger.2018.127)
- Buterin and Griffith describe a finality overlay for a proof-of-work chain. The general hybrid idea has prior art. [Casper paper](https://arxiv.org/abs/1710.09437)
- ARQ's committee uses ML-DSA-65. Its security assumption concerns signatures. [NIST FIPS 204](https://csrc.nist.gov/pubs/fips/204/final)

# ARQ EVM

For the live network, see [mainnet settings and security limits](MAINNET.md).

## Isolated staging environment

The staging feature executes Ethereum transactions in the ARQ validators. Each replica runs [REVM](https://docs.rs/revm/19.7.0/revm/) with the Shanghai rules, computes an updated snapshot and signs the ARQ block only after execution. The live chain and the public [Rabby view](../ops/rabby/README.md) have no write path through this experiment.

## Account authorization

| Sender | Submission method | Required for acceptance |
| --- | --- | --- |
| Standard | `eth_sendRawTransaction(raw)` | Valid Ethereum signature, numeric chain ID, balance and nonce |
| Protected | `arq_sendProtectedTransaction(raw, proof)` | All standard checks plus ML-DSA-87 **and** SLH-DSA-SHAKE-256s from the keys bound to this account |

Both use the same EVM account and nonce format. The test supports replay-protected [legacy transactions](https://eips.ethereum.org/EIPS/eip-155) and [type 2 transactions](https://eips.ethereum.org/EIPS/eip-1559) including access lists. The decoder checks canonical encoding, low-s signatures and the staging ID `1095913733` (`0x41525105`). The trial never derives a spending key from an ARQ Watch alias.

The first EVM block commits the two trial accounts and the protected public keys. Each validator build pins the SHA3-256 of the funding record. The policy lives in authenticated state. Submitting an ordinary Ethereum transaction from the protected sender fails, even if its Ethereum signature is valid. Sending a proof for a standard account also fails.

[The test signer](approval.mjs) hashes the domain `ARQ_EVM_APPROVAL_V1`, 32-byte ARQ chain ID, 20-byte recovered sender and 32-byte Ethereum transaction hash, in that order, with SHA3-256. Both algorithms sign the digest with the same domain as their context. The proof concatenates the 4,627-byte ML-DSA signature and 29,792-byte SLH-DSA signature. The transaction hash covers the signed transaction, including the nonce, recipient, funds, calldata and gas limits.

Category 5 finality protects both types of block inclusion. A standard account still relies on its Ethereum signing key. The protected policy covers transactions originating from the protected account. It cannot strengthen independent contract authorizations such as a token permit checked only by ECDSA. The fixture signer is a Node.js test client. An installed Rabby or GH0ST Wallet does not yet provide the protected authorization flow.

## State, fees and finality

The production ARQ chain ID is explicitly rejected for EVM bodies. The normal validator build leaves the trial feature disabled. Four separate disposable replicas commit the EVM body, previous state root, resulting state root, gas and block outcome through the existing consensus path. The original precommit quorum remains mandatory. At least three of four seats must also produce valid ML-DSA-87 and SLH-DSA-SHAKE-256s block signatures.

Each trial sender receives 1,000 synthetic wGH0ST at height 5. This supply has no claim on the bridge. The EVM represents a whole token as 10¹⁸ units. One ARQ-side nano-wGH0ST equals 10⁹ EVM units. The trial uses a zero base fee, a fixed effective price of one nano-wGH0ST per unit of gas and a dedicated fee recipient. A 21,000-gas payment costs **0.000021 wGH0ST**. A reverted call pays for gas and retains its nonce increment while rolling back its contract changes. The driver checks the fee account and conserved total supply after every slot.

Accounts, bytecode, storage, policies, recent roots and current receipts are encoded in a deterministic order. The ARQ state commitment covers these bytes. The trial uses a bounded snapshot, synthetic five-second timestamps and a zero randomness field. It does not implement Ethereum historical proofs, a production fee market or an Ethereum header chain. Do not rely on the trial for randomness or historical block hashes.

## Contabo results · 13 December 2026

Both runs used separate disposable networks on one host with an eight-CPU quota and a 4 GiB memory limit. Each scheduled 13 five-second slots including the initial EVM funding block and one empty block.

| Run | Block gas limit | Transactions in 65 seconds | Slowest certification | Trial wGH0ST fees |
| --- | ---: | ---: | ---: | ---: |
| [Default](contabo-2026-12-13.jsonl) | 60,000,000 | 9,605 | 2.978 s | 0.201885727 |
| [Peak](contabo-peak-2026-12-13.jsonl) | 210,000,000 | 28,605 | 4.874 s | 0.600885727 |

All 26 scheduled blocks met their deadline. The peak run certified two consecutive 10,000-transfer blocks in 4.539 and 4.874 seconds. This corresponds to 2,000 simple transfers per second for ten seconds. The second slot took 4.934 seconds including RPC publication. Both peak blocks used the entire trial gas allowance. The default limit stays at 60 million.

The high-volume batches were pre-signed, direct validator inputs from one standard sender to one recipient. The timings include EVM execution, both quorums and snapshot persistence. They exclude signing, user-facing RPC ingestion and wide-area transport. The tests do not establish sustained throughput or a protected-account TPS rate.

Each run included five transactions submitted over loopback RPC. A standard sender deployed a Solidity contract and paid 0.5 test wGH0ST. The protected sender set the contract value to 42, called a reverting function, then sent 0.125 test wGH0ST. The state remained at 42 after the revert. Each run rejected ten invalid submissions, including invalid proofs, downgrades, replay attempts and a changed call.

One seat missed a 2,000-transfer block, caught up from its certificate and voted again on the following block. The default run took 3.568 seconds including that catch-up. Before the completed tests, two runs stopped at height 5 due to a missing hexadecimal prefix in a parent comparison and a mismatched expected error string. Both issues were in the trial harness.

Both runs ended with byte-identical snapshots across the four validators. A separate replay from genesis reproduced the final root. Corrupting a Category 5 signature at the protected contract call and at the three-vote block caused replay to reject each certificate without changing the database.

Local Rust suites passed 48 tests in the default build, 48 in the EVM feature build and 52 with all features enabled.

## Reproduce the run

Use a fresh directory outside the checkout. The private package includes disposable validator secrets. Keep the package off GitHub, use a trusted isolated host and discard it after testing. The host needs x86-64-v3 Linux, systemd, Python 3 and room for the archives.

```sh
umask 077
trial=$(mktemp -d)
rustup target add x86_64-unknown-linux-musl
cargo fetch --locked
npm ci --ignore-scripts --prefix evm
cargo test --release --locked --workspace --features arq-local-validator/evm-trial
python3 evm/build.py "$trial/normal"
sh evm/run.sh "$trial/normal/evm.tgz" ssh staging > "$trial/normal.jsonl"
python3 evm/verify.py "$trial/normal.jsonl"
python3 evm/build.py "$trial/peak" --peak
sh evm/run.sh "$trial/peak/evm.tgz" ssh staging > "$trial/peak.jsonl"
python3 evm/verify.py "$trial/peak.jsonl"
```

The harness starts a loopback JSON-RPC server in the service's private network namespace. It shuts down at the end of the run. The tests use the public Ethereum transaction format for the standard path and the additional proof parameter for the protected path. Queries include chain ID, balance, nonce, bytecode, call, gas estimate, receipt and account policy. Transaction signing is external to the validators. The gateway uses in-memory pending transactions and receipt indexing. It is unsuitable for an internet-facing RPC.

The driver schedules one proposal every five seconds. It starts each validator in a fresh process, takes one seat offline, replays its missing block and checks its next vote. It also audits every replica independently and replays the archive from genesis into a separate database. The [transcript checker](verify.py) checks timing, parent continuity, votes reported, fee totals and replay results. Reproducing actual cryptographic checks requires rerunning the validators.

## Deployment boundary

The next gates are backed wGH0ST funding with withdrawal accounting, persistent transaction admission and indexing, a user-facing protected signing flow with key recovery, independent security review and multi-host fault tests. Never fund this staging network, use its aliases for deposits or import a real wallet key into the test tools.

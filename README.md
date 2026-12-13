# ARQ

ARQ (Authorization, Rotation, and Quorums) is the standalone post-quantum Layer 1 project in the [GH0ST ecosystem](https://gh0st.fyi/). ARQ has its own genesis, validator set and transaction rules. The local Rust ledger implements prefunded registration, transfers, and address-preserving policy rotation. The runner writes one locally accepted transaction per height. The four-process development network adds signed BFT rounds, encrypted peer links, and deterministic WASM contracts. The [protocol specification](docs/specification-v0.1.md) describes the intended network.

## ARQ EVM in staging

The [ARQ EVM trial](evm/README.md) runs Solidity contracts inside four ARQ validators. It tests standard Ethereum accounts, protected accounts with two additional post-quantum signatures, synthetic wGH0ST gas and five-second slots. The private trial has no mainnet funds or public write endpoint.

## Watch ARQ in Rabby

[Add the read-only network](https://vmi3773799.contaboserver.net/rabby/) to follow ARQ and wGH0ST balances. The [setup and verification guide](ops/rabby/README.md) covers address mapping, the fixed Solidity view and the Contabo trial. Keep payments in GH0ST Wallet. Never send to a watch alias.

## Validator enrollment in staging

The [randomized committee trial](docs/randomized-committee.md) draws four miners from twelve applicants without KYC. It enforces one seat per winning application. Multiple applications can have the same owner.

The [enrollment guide](docs/validator-enrollment.md) covers signed miner applications, the reviewer queue, one active seat per verified operator ID, and the Contabo tests. That separate test uses a simulated issuer on a disposable network. Public mainnet enrollment and rewards remain disabled.

## GH0ST and Robinhood Chain

ARQ validators authorize and finalize ARQ blocks. The first planned GH0ST integration is a daily checkpoint on Robinhood Chain. An archive publisher would collect a contiguous range of finalized ARQ blocks, mirror the signed records, and post a receipt containing the ARQ chain ID, height range, final state root, archive digest and previous checkpoint digest. Anyone with the trusted starting state and validator roster could download the archive, verify its digest and replay the signed records.

The first checkpoint milestone is to reproduce height 257 from the [private staging trial](docs/contabo-stress-2026-12-07.json) and match its state root to a Robinhood Chain testnet receipt. The publisher and receipt are planned. Daily publication requires a persistent ARQ network with a stable chain ID.

## Persistent ARQ network

The [network configuration](networks/arq.json) and [public genesis](networks/genesis.json) identify the chain running on Contabo. Genesis allocated 99,600,000 ARQ to treasury and 100,000 ARQ to each of four validator operating accounts, with nine decimal places. Voting keys and spending keys are separate. Four systemd services supervise the validators on one host and finalize admitted transactions as they arrive. Starting at height 5, a persistent producer requests an empty block every five seconds during idle periods. Empty blocks advance height with zero transfers, fees or rewards. The [public RPC](https://vmi3773799.contaboserver.net/v1/status) accepts signed envelopes and forwards them to the operator’s local queue. The chain executes native ARQ envelopes and WebAssembly contracts.

From height 4, each new mainnet commit requires three distinct enrolled validators to sign with both ML-DSA-87 and SLH-DSA-SHAKE-256s. Each validator verifies this certificate again on startup. The [activation payment](https://vmi3773799.contaboserver.net/#tx/9bdf83ba4829921f3b09d5bb0a368c44e1a9de0188fcbf8e55fee37a413b66ed) exercised the rule through GH0ST Wallet.

Install the [GH0ST Wallet desktop extension](gh0st-wallet-arq-desktop.zip) in Chrome. Open **ARQ wallet**, enter the sending address, and select **Load balance, nonce and expiry**. Enter the destination and amount in base units (1 ARQ = 1,000,000,000 base units). Select the sender’s local signing file, choose **Review transaction**, then **Sign and send**. The wallet signs locally and links to the finalized receipt in the [live explorer](https://vmi3773799.contaboserver.net/). An offline signing option remains available.

The native HTTP API exposes `GET /v1/status`, `GET /v1/blocks?limit=25` (with optional exclusive `before` height), `GET /v1/blocks/{height}`, `GET /v1/transactions/{id}` and `GET /v1/accounts/{address}`. From height 4, the block receipt and individual validator signatures are available at `/v1/blocks/{height}/finality/receipt.json` and `/v1/blocks/{height}/finality/{seat}.vote`. Submit signed wire bytes as `application/octet-stream` to `POST /v1/transactions`. The [public wallet test](docs/launch/public-wallet-transfer.json) records the receipt and account balances. Read the four replicas with `runuser -u arq-chain -- python3 -B /opt/arq-chain/fleet.py status`. If a validator stops mid-vote without a persisted certificate, its signing guard halts that height for recovery. Preserve its signing journal.

The [verified explorer snapshot](explorer/arq.html) includes the wallet registration and first native transfer. The [launch receipt](docs/launch/wallet-transfer.json) includes all five final balances and both four-service restarts. The [public proof archive](docs/launch/certified-blocks-1-2.tar.gz) contains the certified blocks, public keys and snapshots for independent replay.

The [wrapped ARQ contract](bridge/robinhood/WrappedARQ.sol) implements minting from a verified deposit and burning for a return to ARQ. Its local EVM test uses a fixture that recognizes one deposit. It checks supply, recipient, withdrawal details and duplicate claim rejection. A working bridge still requires a native lockbox, authenticated cross-chain finality or attestations in both directions, and an end-to-end test against both networks.

## Run locally

On macOS or Linux with Rust 1.99.1 and Python 3, run these commands from this directory.

```sh
cargo build --locked --release --workspace
cargo test --locked --workspace
python3 scripts/local-ledger-demo.py
rustup target add wasm32-unknown-unknown
./scripts/testnet-local.sh --validators 4
```

The single-ledger demo creates temporary keys and a genesis database, pays a second account, registers it, rotates the sender to a two-signature policy, spends under that policy, and checks that replay leaves the root unchanged. Each submission opens and closes the database. For persistent experiments run `target/release/arq-wallet --help` and `target/release/arq-node --help`. Wallet files contain unencrypted private keys with owner-only permissions. Use disposable local keys.

## Local protocol profile

- The genesis chain ID binds a 32-byte network identifier and the sorted address/amount allocation. Each account starts unregistered. The transaction nonce is the next expected nonce, starting at zero. Expiry is inclusive of the execution height.
- The [wire profile](docs/wire-v1.md) defines the signing bytes. Registration uses the envelope signature as the initial proof of possession. Rotation requires a separate signature from the new policy and envelope authorization from the old policy.
- Test gas costs are 100 per envelope, 1 per byte, 2,000 per ML-DSA verification, 10,000 per SLH-DSA verification, plus 200 for transfers or 500 for registration or rotation. Rotation charges for the new proofs as well. The local price is one base unit per gas. The runner reserves the signed maximum and refunds the excess. Collected fees accumulate in the state. A valid transfer that fails during execution consumes its nonce and gas.
- The authenticated state commits the chain, height, genesis supply, collected fees, account count, and Merkle root of address-sorted account records. Snapshots take an exclusive writer lock and use file sync, atomic rename, and directory sync. This prototype recomputes the tree and rewrites the snapshot for each local transaction.
- Crypto tests include NIST ACVP key-generation samples distributed with the pinned crates (ML-DSA-65 case 26 and SLH-DSA-SHAKE-192s case 51), domain and key rejection, and mandatory verification of both signatures for hybrid accounts. A normal ML-DSA transfer encodes to 3,473 bytes.

The release commands cover local development. The project is unaudited. Wide-area validator networking remains open.

## Consensus milestone

The single-height simulator uses an explicitly supplied stake-weighted committee, signed proposals, ML-DSA prevote and precommit certificates, validated block IDs, round locks, and prior-round proofs. Four replicas independently execute the same signed transaction and compare the resulting block ID. Tests cover a delayed commit, a two-voter partition, a repeated voter, an incorrect proposer, and a lock change. Run them with `cargo test --locked -p arq-consensus`.

The signer persists its highest decision before releasing a signature and rejects conflicting votes after restart. The local runner refuses to resume an interrupted voting height with lost lock state. It can rejoin by verifying a commit certificate and re-executing the transaction from its own prior state. Its signing journal assumes intact, non-rolled-back storage.

## Four-process testnet

The launcher creates a fresh local genesis, four equal-weight seats, four separate databases, and separate transport and voting keys per seat. Processes connect over Unix-domain sockets with ML-DSA-pinned peers, hybrid ephemeral X25519 and ML-KEM-768 key establishment, role-bound transcript signatures, HKDF-SHA3-256 directional keys, and encrypted key confirmation. ChaCha20-Poly1305 records have implicit per-direction counters and a session cap of 2²⁰ records. The scripted driver opens fresh sessions each height.

The run registers and funds accounts, rotates a sender to BOTH, spends under the new policy, deploys a Rust counter, and calls it with value. Three validators certify the deployment while the scheduled proposer is offline. The returning validator rejects a damaged certificate, verifies the intact certificate, re-executes the deployment, and participates in the next block. Each process checks its post-execution root. The launcher checks the stored value and balance in all four reopened databases and removes its temporary directory on exit.

The program starts one OS process per participating validator per height. The test harness specifies which processes are online, supplies one signed transaction, and coordinates startup. Its committee is fixed at genesis. The consensus library separately exercises round locks and delayed certificates. Continuous proposal service, automatic timeout and peer discovery, remote state sync, epoch staking and slashing, authenticated wallet RPC, and independent review remain open. The local transport profile uses a 60,000-byte transaction cap so each proposal fits a single encrypted record. WAN operation needs fragmentation or a lower protocol-wide block cap.

### Contabo staging

The [offline explorer](explorer/staging.html) contains a seven-block private run. Search by height, transaction ID, sender or recipient and select a row for its execution result and validator vote count. For a fresh archive, run `python3 scripts/four-validators.py --state-dir /tmp/arq-example` with a new directory name, then `python3 scripts/export-explorer.py /tmp/arq-example /tmp/arq-explorer.html`. The exporter replays the ordered signed records from the saved genesis, verifies each certificate against the run's public roster and compares the resulting tip with all four stored replicas before replacing its output. Older runs need their original genesis snapshot to use this exporter.

The installed release under `/opt/arq-stage/current` contains Linux binaries, the counter WASM and the testnet runner. Run `/opt/arq-stage/current/scripts/testnet-contabo.sh` as the host administrator to start a fresh seven-height trial. Each trial creates a new genesis and a private directory under `/var/lib/arq-stage/runs`. That directory retains the four validator databases, signed block archives, signing journals and disposable wallet keys. Keep it private.

The one-shot systemd job runs as the unprivileged `arq-stage` account with a two-CPU quota, a 2 GiB memory ceiling and Unix sockets inside a private network namespace. It exits after checking the counter and balances on all four replicas. To inspect a retained replica, run `runuser -u arq-stage -- /opt/arq-stage/current/target/release/arq-node status /var/lib/arq-stage/runs/RUN_ID/val-0/db`.

## WASM contracts

The protocol adapter pins wasmi 2.0.5, disables floats, and bounds code, stack, memory, tables, events, storage slots and call depth. The local execution budget combines VM fuel and explicit host charges. Nested calls receive a portion of the remaining budget. Failed calls discard transfers, writes, result bytes and events. Valid failed transactions retain consumed gas and nonce changes. Local fees add 1,000 intrinsic gas for deploy or 500 for call, plus runtime and host charges.

The Rust SDK exposes the imports in the specification. Counter argument 00 reads the current value and 01 increments it. The PQ-auth example takes an algorithm tag, public key, signature and message, and verifies using the ARQ_CONTRACT_VERIFY_V1 context. Build both examples with `cargo build --locked --release --target wasm32-unknown-unknown -p arq-counter -p arq-pq-auth`. A deployed address hashes ARQ_CONTRACT_V1, the sender, little-endian nonce, 32-byte salt and the code digest with SHA3-256. The ledger binds code and storage into the account tree.

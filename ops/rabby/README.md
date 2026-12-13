# ARQ for Rabby · read-only network

This staging build lets an EVM wallet watch ARQ. It cannot move assets, sign messages, accept approvals or deploy contracts. An Ethereum signature never authorizes an ARQ payment. Use [GH0ST Wallet](https://wallet.arq.fyi/) with the full native address for payments.

## Add the network

Open [ARQ Watch](https://vmi3773799.contaboserver.net/rabby/). In Rabby choose **More → Add Custom Network** and copy the four fields.

| Field | Value |
| --- | --- |
| Network | ARQ Watch |
| RPC | `https://vmi3773799.contaboserver.net/rabby/rpc` |
| Chain ID | `4280913` |
| Currency symbol | `ARQ` |

Leave the explorer field blank. ARQ explorers expect 32-byte addresses. Paste a **public** 64-hex-character ARQ address into the lookup on the setup page. Use the resulting alias only as a **Watch Address** in Rabby. Your normal EVM address has no link to your ARQ account and normally shows zero. Rabby lists custom networks separately. Select ARQ Watch when viewing the watch account.

For wGH0ST, add the custom token `0x4152510000000000000000000000000000000001` on this view only. It uses nine decimals. The address points to a local Solidity reader and is never a deposit destination. No funds, signatures, recovery phrases or third-party identity information are required. The lookup sends the public address to this server.

## Trust and address rules

* The adapter reads the public snapshot and corresponding block archive. It recomputes the native state root, checks the original precommit quorum and verifies ML-DSA-87 and SLH-DSA-SHAKE-256s for each distinct Category 5 signer against the pinned mainnet roster.
* A 20-byte display address is derived from the entire 32-byte ARQ account with a chain-specific hash. Never send to a display address. A Rabby account does not acquire control over the underlying account.
* The numeric network ID is 4280913 (0x415251, ASCII ARQ). It identifies this view only. Native ARQ keeps its full chain ID and nine decimals. The adapter scales ARQ balances by 10^9 because Rabby custom networks use eighteen decimal places.
* Local read calls execute a fixed Solidity view in a temporary EVM. No EVM state or transaction is written to ARQ. The wallet trusts the serving endpoint for display. Rabby does not verify ARQ signatures itself.

The alias is the final 20 bytes of SHA3-256 over the ASCII domain `ARQ_RABBY_VIEW_V1`, the 32 native chain bytes and all 32 native address bytes. The view rejects duplicate aliases in a snapshot. This hash supports display only. It never establishes authority or changes a smart wallet's recipient.

The endpoint follows the latest authenticated snapshot. It pins the chain, the original voting roster and the Category 5 roster, requires at least three distinct votes for each quorum and checks the body hash. The verifier recomputes the root over both native and wrapped state. The service persists the last verified height and rejects regressions or same-height changes. It checks parent continuity for adjacent heights. After a gap, it independently verifies the newer certified snapshot without replaying missed blocks. A failed refresh can serve the previous verified view until its 20-second freshness limit. Freshness uses the publisher's local file time.

Ethereum-shaped headers use ARQ state roots as identifiers and local publication times. The transaction list contains no Ethereum transactions. Nonces refer to the empty EVM transaction space. Historical state, arbitrary bytecode, fee simulation, spending and contract deployment are unavailable. The RPC omits historical native transfers from the Ethereum view. For native history use the [ARQ explorer](https://explorer.arq.fyi/). The custom methods are `arq_getFinality`, `arq_getWatchAddress` and `arq_getAccount`.

## Contabo test on 13 December 2026

An isolated service read public ARQ state with a private network namespace. The [test report](contabo.json) records the measured run. The load test sent 1,000 four-call batches with eight clients over loopback. It measures read latency only. Seven signing, gas estimation and write methods failed as expected. The verifier accepted three- and four-seat certificates and rejected ten corrupted inputs. The first HTTPS deployment rolled back because nginx appended a second index filename. An exact internal rewrite fixed the setup page, and both the page and RPC passed HTTPS checks.

Rabby v0.94.20's [custom network service](https://github.com/RabbyHub/Rabby/blob/v0.94.20/src/background/service/customTestnet.ts) ran in an isolated harness using its actual add, validation and balance methods. The harness uses in-memory chain storage, a fetch transport and viem against the public endpoint. It accepted the network, rejected a mismatched ID and a duplicate, and matched the native account at height 53,711. The wGH0ST comparison used a zero balance, with a separate nonzero test fixture. Browser checks covered the setup page at widths 390 and 1300. The installed wallet UI was not tested end to end.

## Reproduce

From the repository root, build the Linux verifier and the JavaScript bundle. The current host uses x86-64 Linux. Install the matching Rust target and use the pinned toolchain.

```sh
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld
cargo build --locked --release -p arq-local-validator --example rabby-view --target x86_64-unknown-linux-musl
cd ops/rabby
npm ci --ignore-scripts
npm run build
npm test
cp ../../target/x86_64-unknown-linux-musl/release/examples/rabby-view dist/
cp ../../assets/arq-icon.png dist/arq.png
cp watch.js watch.css index.html arq-rabby.service location.conf install.sh trial.py check_proofs.py dist/
curl -fsSL https://raw.githubusercontent.com/RabbyHub/Rabby/v0.94.20/src/background/service/customTestnet.ts -o dist/rabby.ts
node check-rabby.cjs dist/rabby.ts
```

The harness pins the SHA-256 of the upstream source. The build artifacts contain no wallet keys. On the staging host, run `python3 check_proofs.py` and `python3 trial.py` from the packaged directory with read access to the public view and a writable temporary directory. The trial starts its own loopback server on port 18792, so use a private network namespace. The initial installation script assumes the existing ARQ public nginx host, systemd, Node.js and the arq-rpc group. It refuses to overwrite an existing installation. The service uses a dedicated dynamic identity and has no access to the admission socket or validator directories.

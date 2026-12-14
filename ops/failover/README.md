# ARQ mainnet validator handover

The [release](mainnet-release.json) took effect at [block 79,125](https://explorer.arq.fyi/#block/79125) on 14 December 2026. All four original seats released the state at height 79,124. All twelve successor seats accepted it. The network requires at least eight distinct precommits and eight distinct Category 5 votes per block. Each Category 5 vote includes ML-DSA-87 and SLH-DSA-SHAKE-256s signatures. The first four seats kept their original public keys.

Three servers each hold four seats. A server outage leaves eight seats available. A malicious server could sign conflicting messages with four keys, enough to overlap two eight-seat quorums. The staging tests covered outages and recovery. They provide no guarantee against compromise of a host. The original server still serves wallet admission and public API traffic. Bridge deposits and withdrawals remain paused.

## Independent check

Use the [signed public bundle](transition.bin) and trusted release file from the same revision. Run these commands from the repository root with Node.js and the locked EVM dependencies installed.

```sh
npm ci --ignore-scripts --prefix evm
curl -fsS https://explorer.arq.fyi/v1/blocks/79124/finality/certificate.bin -o 79124.commit
curl -fsS https://explorer.arq.fyi/v1/blocks/79125/finality/certificate.bin -o 79125.commit
node ops/failover/verify-release.mjs ops/failover/transition.bin 79124.commit 79125.commit
```

The verifier checks the bundle digest, public keys, role-specific endorsements, both certificates and the parent link. Append consecutive certificate paths to verify additional blocks. This checks signatures and continuity. Full state verification requires executing the transactions. See the [activation sample](mainnet-sample.json) and [test results](RESULTS.md).

## Historical four-seat failover experiment

Staging only. This directory leaves the mainnet validator and its signing policy unchanged. Do not install these binaries on a production seat or copy any live keys into this test.

Four workers run with separate databases, signing journals, local archives and peer endpoints. Each has only its own signing material and the public roster. No common rounds directory, controller-issued participant list or fifth voter is used. Each worker decides locally when it has three matching votes. A two-seat partition must stop. Recovery replays sequential certificates and executes each payment against the local parent.

The workload is a finite sequence of signed ARQ transfers on a disposable ledger. Each seat has the same ordered transaction hashes, so there is exactly one eligible body per height. This isolates failover from transaction ordering. It does not solve view changes with competing live proposals. The test driver schedules faults and measures progress. It cannot finalize a block.

Keep the build and runtime directories private and outside Git. They contain disposable secrets. Publish source and sanitized measurements only.

## Reproduce on Linux staging

Use the repository's pinned Rust toolchain, a populated Cargo cache, the x86_64-unknown-linux-musl target and rust-lld. The build machine needs Python 3.10 or newer. Use Python 3.12, OpenSSL 3 and systemd on the x86-64 Linux staging server. The shell wrapper creates a transient low-priority service with a private loopback network and temporary storage. It limits the entire trial to four CPU equivalents and 2 GiB.

From the repository root run the following on the build machine.

```sh
umask 077
base=$(mktemp -d)
python3 -B ops/failover/build.py "$base/build"
cp ops/failover/{peer.py,trial.py,contabo.sh} "$base/build/"
```

Transfer only trial.tgz and those three scripts through an authenticated private channel into an empty private staging directory. Verify the transfer hash. Run the following there with privileges to start a transient unit.

```sh
bash contabo.sh 35 40
```

The numbers select the last height and a synthetic 40 ms delay per peer fetch. Three bootstrap blocks initialize the test chain. Height 4 activates the isolated roster. Heights 5–35 carry batches of one to three real signed test transfers each. The disposable payment key stays on the build machine. Each ordinary proposal starts at two suppliers and is available from any replica that fetched it. At height 20 all four start with the body to isolate quorum loss from body availability.

Each worker pulls from its peers over mutually authenticated TLS 1.3 with pinned certificate fingerprints. TLS uses conventional test certificates. Block security uses the existing ML-DSA voting quorum and Category 5 dual signatures. The Rust driver checks the pinned workload digest, executes the candidate and uses the existing durable signing journal. A valid three-seat prevote quorum precedes precommit. Three matching precommits precede Category 5 signing. Archive verification and re-execution precede catch-up. Quorum subsets can differ. Compare state roots and signed contents across seats rather than expecting identical archive bytes.

The injector stops each seat for two blocks, interrupts a prevote, partitions both pairs, heals them, isolates one seat, stops another for six blocks and interrupts a precommit. Time with no quorum is reported separately. A third durable commit is the timing measurement, so variation in signing and transport can shift completion relative to the five-second slot. Each history is audited from genesis. The negative controls use detached copies and restore the original proof before a final positive control.

## Four-host rehearsal

Use a fresh private staging directory with no previous trial state. Extract only the newly built trial archive into it and place peer.py and trial.py alongside the extracted files. On a trusted provisioning machine, substitute the private tunnel addresses in seat order.

```sh
umask 077
start=$(($(date +%s)+900))
python3 -B trial.py 35 0 --split-for-hosts "$start" 10.11.0.1 10.11.0.2 10.11.0.3 10.11.0.4
```

Send only seat0 to host 0, seat1 to host 1 and so on. Each directory contains its own test secrets. Keep the combined archive off the hosts. The staging certificates last one day. Allow only the four tunnel peers to reach TCP port 39120 plus the destination seat number. Keep clocks synchronized. Run each worker as a separate unprivileged account in its own directory with `python3 -B peer.py`. Capture stdout separately and restart with the same state. The worker stays available to serve late peers after the last height. Stop it after every peer catches up. For seat number N, run `./arq-local-validator audit-seat . N` in its directory. Compare every root and audit height. Destroy test secrets after the rehearsal.

## Limits before promotion

The single-machine harness simulates link cuts at the application layer. It shares a kernel, user and disk. The split mode prepares individual seat directories for a later physical test. Its clocks and peer latencies must be measured there. The fixture uses a pinned workload in round zero and does not accept arbitrary wallet traffic. Production requires a reviewed proposal and view-change protocol for different mempools, private per-host key generation, safe key migration without duplicate signers, independent storage recovery, and testing with the RPC, AI and bridge services. Never run the staging fixture with a production roster.

## Lossless archive rehearsal

The optional [offline packer](cold.py) runs outside block production on copies of finalized V2 certificates. It preserves every byte, including all signatures. Each segment has a separately trusted SHA3-512 manifest digest. It uses Zstandard when smaller and a systematic (4,2) Reed–Solomon code. The four equally sized pieces are A, B, A+B and A+2B over GF(256) with reduction polynomial 0x11d. Any two distinct intact pieces reconstruct the segment. The manifest must be retained separately.

Use Python 3.10 or newer with the zstd executable. Run from this directory with a directory of contiguous height.commit files. Output directories must be new.

```sh
python3 -B -m unittest test_cold test_peer
python3 -B bench_cold.py /path/to/copies 70998 76
python3 -B cold.py pack 70998 16 /path/to/copies sample
```

Save the printed digest in a trusted catalog independent of the archive. Supply that digest, the manifest and any two good pieces to recover into a new directory.

```sh
python3 -B cold.py restore "$trusted_digest" sample restored
```

For a real deployment the recent recovery window should stay local in full. Use one verified canonical certificate stream for all four pieces. Different valid quorum subsets may have different bytes. Mixing separately packed histories will fail validation. The manifest digest needs independent authentication and the recovered blocks still require the usual consensus checks. Distribution, catalog replication, read routing, repair and pruning are outside this experiment. Never delete a source archive on the strength of this output alone. The tool has no deletion or production write path.

## Twelve validators on three hosts

This is a separate staging experiment. It uses three groups of four equal votes. A strict supermajority of 12 requires 9 signatures in each voting system. Removing one group leaves 8, so losing a host must stop finalization. Losing one validator from each host leaves 9 and permits progress. MAC addresses, IPs and seat count do not establish independent operators.

Run from this directory using a private location outside the repository. The file hosts.json must be a JSON list of the three assigned IPv4 addresses in host order. Use an authenticated encrypted transport for all bundles and destroy them after the experiment. No outside machine relays peer traffic or votes.

```sh
umask 077
base=$(mktemp -d)
python3 -B build_fleet.py "$base/trial" 12
python3 -B fleet_pack.py "$base/trial/ledger" /private/location/hosts.json "$base/out"
```

Verify the generated bundle hashes. Transfer only host0.tgz to the first host, host1.tgz to the second and host2.tgz to the third. Each staging machine needs the launcher, Linux x86-64, Python 3.10 or later, systemd with cgroup BPF IP filtering, tar, zstd, a synchronized clock and connectivity between the assigned addresses. Workers bind only to the assigned server address on TCP 39120–39131, four consecutive ports per machine. Allow traffic solely among the three hosts. The separate TLS certificates last one day.

Choose one shared UTC epoch in seconds far enough ahead to start all three launchers. Set the variables to the corresponding local index, archive and its expected SHA-256, followed by the same three addresses on each host. Run the following with administrator privileges for the transient unit.

```sh
bash run_fleet.sh "$index" "$start" "$archive" "$sha256" "$ip0" "$ip1" "$ip2" > run.log 2>&1
```

Return the three logs privately to the build machine and run the check in host order.

```sh
python3 -B check_fleet.py run0.log run1.log run2.log
```

No boot unit is installed. Each worker stops its own staging group for ten seconds following height 6, 10 or 14. After height 18, all hosts stop one seat through height 20. Receipts include the wall time of each observed local commit. The checker uses the ninth observed commit and reports the ordinary intervals separately from the outage and first recovery interval. Clocks are NTP-synchronized. This is a process failure rehearsal with live network links. It does not power off a VPS, interrupt the production network or demonstrate resilience to a region outage.

The compression test on each host encodes one audited certificate stream from that host and restores all six pairs locally. These are separate experiments. Do not combine shards from different streams. The packer currently uses one offline provisioning machine for disposable keys. Production would require independent custody and approved migration.

### Eight votes in the twelve-seat staging network

The default trial still requires nine. For the outage experiment, use a fresh private directory and explicitly select eight. The builder limits the change to the disposable source tree. The weighted certificate check accepts the exception only on that fixture's chain ID from height four onward with twelve seats and twelve total votes.

```sh
umask 077
base=$(mktemp -d)
python3 -B build_fleet.py "$base/eight" 12 --threshold 8
python3 -B test_fixture.py "$base/eight/ledger"
python3 -B fleet_pack.py "$base/eight/ledger" /private/location/hosts.json "$base/out"
```

Use the same launch procedure on the three servers. Afterward, run the checker with the matching threshold.

```sh
python3 -B check_fleet.py --threshold 8 run0.log run1.log run2.log
python3 -B test_quorum_model.py
```

Each server stops all four staging processes in turn for 11.5 seconds. The other eight must certify two heights during each outage. Returning seats must replay the missed blocks. After height 18, five seats stop together. The seven remaining seats must produce prevotes but no precommits or certified blocks until recovery. The checker measures time at the eighth local completion, including the single-host outages. It excludes the deliberately blocked height and first recovery interval from the ordinary timing statistics.

**Safety limit.** With one silent host, the remaining eight seats can keep voting. If one host controls four signing keys and signs conflicting proposals, its votes plus either of the two honest groups can meet the eight-vote rule. For example, groups A+B and A+C share only A. Category 5 signatures authenticate each vote. They cannot prevent an operator from using its own keys twice. This rehearsal uses a fixed proposal sequence and measures availability under process loss. It cannot establish safety against a malicious host or prove production readiness.

### Signed checkpoint replay

Start with a fresh eight-vote fixture and an empty private output directory path. The checkpoint export contains only a public ledger snapshot at `val-0/db/snapshot`, the four public ML-DSA voting policies at `public/vote-0` through `public/vote-3` and the 22 certified archives under `certs/<height>`. Use the snapshot height and 21 consecutive successors containing ordinary signed payment batches. Keep the export outside source control.

```sh
node checkpoint.mjs "$checkpoint" "$base/eight/ledger/net"
python3 -B build_shadow.py "$base/eight/ledger" "$checkpoint" "$base/replay"
python3 -B fleet_pack.py "$base/replay" /private/location/hosts.json "$base/replay-bundles"
```

Use the same isolated launchers and eight-vote log checker as above. The first receipt must match the copied snapshot. The compiled replay worker checks each original body, its parent and its result. The temporary replay build extends Qwen seat indexing to twelve for replay and audit initialization. This workload exercises payments only. It provides no Qwen execution throughput measurement. Never use the replay binaries or fixture keys for production.

Run the optional client and bridge checks from the project root with dependencies installed in `evm` and `bridge/robinhood`.

```sh
node --test evm/epoch-certificate.test.mjs
node bridge/robinhood/evm/epoch/test.mjs
(cd ops/public && PYTHONPATH=../contabo python3 -B -m unittest discover)
```

### Fresh payment and proposer failover

Use a new private builder directory for every run, including a retry. The `--fresh` option registers three independent test accounts at genesis bootstrap. Each host receives one disposable client and four independent validator signing directories. The bundle contains no list of future payments or payment hashes. The controlled client signs one transfer with a fresh amount and the current account nonce after the proposer obtains promises. Only a transaction that executes successfully against a local snapshot may be accepted.

```sh
umask 077
base=$(mktemp -d)
python3 -B build_fleet.py "$base/fresh" 12 --threshold 8 --fresh
python3 -B fleet_pack.py "$base/fresh/ledger" /private/location/hosts.json "$base/out"
python3 -B -m unittest test_proposals test_check_fleet test_peer test_cold test_quorum_model
```

Run each bundle on its assigned host as above. Use the eight-vote checker. Review both the timing gate and the transfer and change-of-proposer counts. The local test controller deliberately suppresses the first offer at two heights, limits another two offers to four seats, stops an entire host group three times and finally leaves seven seats online. All three clients must contribute. The host restarts use a common recovery time after the minority checks finish.

The ordering protocol uses an authenticated crash-fault model. Each acceptor persists its promise and last accepted value using atomic rename and directory sync. A replacement proposer must reuse the highest accepted value from eight promises. The ordering stage cannot finalize. The Rust validator independently executes the transaction and verifies both finality quorums. Only after verification does the pacing guard wait for the common publication phase four seconds into a five-second slot. Replay still validates already committed certificates.

This harness is deliberately restricted to disposable chains and a bounded transfer workload. It has no public mempool, production bridge proof distribution, independent operator key recovery or general-purpose Byzantine view-change proof. It is not a production validator installer.

### Inactive validator preparation

The standby provisioning script creates four host-local key sets and returns public bytes only. It never enrolls a validator, starts a service, changes an active key or signs a transaction. Repeated use on an existing installation checks its start index and permissions. A separate public roster checker combines both public exports with the four original policies. The [roster digest](standby-roster.json) deliberately carries a null activation height. A public digest cannot restore a lost signer. Key recovery and a non-equivocating handover still require verification before activation.

### Mixed transaction rehearsal

To add three burns to a fresh transfer run, add `--instant` to the twelve-seat `--threshold 8 --fresh` builder. This modifies the disposable source tree to give each test account one simulated wGH0ST. In the staging ledger a single fixed test address and destination apply. The preloaded balance is a fixture and is never a valid deposit proof for the real chain. Follow the normal isolated host procedure. Keep the three complete logs in host order without truncating the public certificate lines. Run from the repository root with the original private build still available.

```sh
node bridge/robinhood/evm/epoch/replay-fleet.mjs "$base/fresh/ledger" "$host0" "$host1" "$host2"
```

The [three-host run](remote-approval-results.json) used one disposable bridge identity per seat. Each seat checked the committed body and both sets of votes locally before signing. During each outage only the surviving eight seats contributed to settlement. The handover used eight separately recovered approvals for the test roster. The collector requires all eight surviving identities to be distinct and the collection times to fall within the outage. `collectedMs` measures the interval from the last surviving commit to the last collection using the host clocks. It excludes EVM execution.

The private EVM uses a test token and replays the test timestamps. It rejects seven approvals, duplicate signers, wrong recipients and repeated releases. The payer journal test interrupts the first attempt after signing. Reopening the journal must broadcast identical bytes. The test checks the release and token events, the canonical block, the consumed flag and both balances. A second reconciliation must leave the payer nonce unchanged.

The staging run exercised 18 fresh transfers and three burns in 21 blocks. With one four-seat process group stopped at a time, 18 ordinary intervals averaged 5.000 seconds and ranged from 4.9982 to 5.0022 seconds. Deliberately dropping to seven voters produced intervals of 12.6109 and 7.3889 seconds. All 12 histories matched after recovery. All six two-piece archive combinations restored on each of the three machines. These checks do not exercise an OS reboot or an outage of the production RPC.

### Mainnet handover remains disabled

The trial uses a separate chain, preloaded accounts, known heights and a test escrow. Its binary must never be used as a production validator. Production needs an authenticated migration from the last four-seat block and a replay with every currently supported transaction type, including AI and EVM. Each signer must retain its last signed height across restarts. Restoring signing keys alone cannot safely restore a validator. Fence the old instance and reconcile its signing history first.

Keep existing burns and advances on the original escrow. Do not redirect them to the new balance. Before relaying live withdrawals, verify the one-time guardian binding, escrow generation and quorum on the target chain. Both routes must share a single serialized payer queue. A signed transaction that has expired or reverted requires reconciliation before replacement. The EVM trusts eight ECDSA approvals. Category 5 verification occurs on ARQ.

### Read-only joint handoff checks

The validator command `verify-handoff DB_DIRECTORY BUNDLE` reads a finalized snapshot and checks a proposed change for exactly the next height. Supply a previously verified local checkpoint. No live keys, signer journals, network services or state writes are needed. Success only verifies endorsements. It cannot activate the next committee.

The binary bundle contains all twelve legacy public policies in seat order (1,953 bytes each), twelve Category 5 key pairs (2,656 bytes each), two single-byte counts for release and acceptance, then the release records followed by the acceptance records. Each 37,729-byte record has a one-byte seat, a 3,309-byte ML-DSA-65 signature, a 4,627-byte ML-DSA-87 signature and a 29,792-byte SLH-DSA-SHAKE-256s signature. Duplicate seats within a role are invalid. The previous four seats must appear first. Both roster digests and both committee digests are pinned. The verifier requires three old releases and eight acceptances. Keys retained across epochs sign separate messages for each role. The message also commits to the chain, first height, parent root, both committees, both rosters, seat counts, thresholds and seat number.

Run from the repository root with the EVM dependencies installed. Set ARQ_STANDBY_DIR to the directory containing public-1.bin and public-2.bin and ARQ_CHECKPOINT_DB to a copied, verified mainnet database directory. The interop vector contains disposable public keys and signatures. Its test harness uses fixed counts of three and eight, omitting the two count bytes in the command bundle.

```sh
scratch=$(mktemp -d)
export ARQ_HANDOFF_VECTOR="$scratch/interop.bin"
node --test evm/epoch-handoff.test.mjs evm/epoch-certificate.test.mjs
cargo test --locked --release -p arq-cat5 -p arq-local-validator --lib
cargo test --locked --release -p arq-local-validator --lib -- --ignored
cargo build --locked --release -p arq-local-validator --features qwen-execution-v2
python3 -B ops/failover/test_handoff_cli.py target/release/arq-local-validator "$ARQ_CHECKPOINT_DB" "$ARQ_STANDBY_DIR"
```

The 14 December check verified the same disposable signatures in JavaScript and Rust. Rust rejected the test keys under production pins. Both implementations matched the standby key digests. At the historical snapshot at height 74,060, the command rejected six malformed or unsigned bundles and preserved the snapshot digest. The first real committee change still needs signed endorsements, a production transport, replay through the switch and continuity for the funded bridge.

### Non-voting mainnet replay

The two additional hosts each run one isolated copy of the production replay binary. No voting credentials are installed in the replay service. It needs a local copy of the signed state checkpoint, the four original public policies for peers and voters, and matching production arq-node and arq-local-validator executables. Check the binary digests against the trusted build and verify that the concatenated public voting policies match the embedded four-seat file. Run `node ops/failover/anchor.mjs SNAPSHOT CERTIFICATE` to check the public certificate and emit anchor.json. Transfer the checked manifest, snapshot, executables, public directory and follower.py over an authenticated channel into the root-owned /opt/arq-verify-v1 directory.

The service runs under an isolated systemd identity. Its working directory contains a local ledger, a lock and up to 720 recent compressed archives. Every successor passes the validator's ordinary replay checks before the follower advances. Recovery resumes from the persisted snapshot. Each compressed file is decompressed and compared before the raw copy is removed. The source for new certificates remains the original public RPC. A missing bridge witness or model dependency can stop replay. An observer cannot replace a proposer or keep the chain producing during an outage.

### Signer retirement rehearsal

The Endorser library recomputes the transition from finalized local state and both pinned sets of public keys. It checks each local key pair, acquires the signing journal lock and records the transition before returning endorsements. Retained seats endorse both roles. New seats endorse only acceptance. The retired journal preserves its last decision and refuses normal signing, including under the older reader. Retrying the exact transition is allowed. A different root or height fails. Restoring an earlier copy of a journal can undo this protection. Keep retired signers fenced during disaster recovery.

The rehearsal uses disposable keys. No live journal has been retired. There is no automatic activation. A production transition still requires a new guarded signing path, distributed proposal transport, full replay through the epoch change and a compatible withdrawal route.

```sh
cargo build --locked --release -p arq-cat5
ARQ_TEST_KEYGEN="$PWD/target/release/arq-cat5" cargo test --locked --release -p arq-local-validator --lib joint_signers -- --ignored
cargo test --locked --release -p arq-consensus --test certificates
```

For a historical rehearsal, check the second replay for each seat in addition to the ordinary archive audit. Supply logs in host order. The checker requires four distinct local reports per host with the expected height and root.

```sh
python3 ops/failover/check_fleet.py --threshold 8 --joint host0.log host1.log host2.log
python3 ops/failover/test_check_fleet.py
```

## Read-only legacy bridge reconciliation

Run on a private copy of a recent observer database containing `snapshot` and supply the corresponding finalized block archive. The tool validates the old committee certificate, checks the root against the Rust snapshot reader, then queries both Robinhood contracts at one block. Its output uses 9-decimal ARQ units and 18-decimal Robinhood token units. Exit code 2 indicates legacy accounts remain. A mismatch produces an error.

```sh
cargo build --offline --locked --release -p arq-local-validator --features qwen-execution-v2
node --test ops/failover/bridge-audit.test.mjs
node ops/failover/bridge-audit.mjs "$OBSERVER_COPY" "$CERTIFICATE"
```

Equal totals are a point-in-time check. They cannot establish individual payout delivery, prevent a new direct deposit or authorize a switch. Reconcile transaction IDs, recipients and the relayer queue separately at the boundary. The old contract can still receive transfers. Leave its original proof and receipt path available. The replacement route needs a compatible live validator epoch, guardian enrollment, a tested return and a reviewed release pin. Its Robinhood authorization uses ECDSA. The new route currently excludes EVM aliases.

For the original reserve, run `node ops/failover/legacy-payouts.mjs "$PAYOUT_COPY"` on a directory with a local `queue.json` array and corresponding `<height>.cert` archives. Each row contains the lower-case ARQ burn ID without a 0x prefix in `tx`, numeric `height`, exact Robinhood `recipient`, decimal string `units` in base units and the 0x-prefixed Robinhood payout transaction `hash`. Keep the queue and archives outside the repository.

The checker validates the ARQ certificate, envelope, burn ID, escrow, amount, recipient and EVM alias, then matches a successful canonical Robinhood receipt and exact Advanced and Transfer events. It compares the unresolved entries to the original contract's outstanding advances. A mismatch, incomplete receipt or missing file stops the check. Completeness depends on an up-to-date burn index. Cross-check its cursor and the reserve totals. This tool cannot send funds.

## Successor candidate verification

The successor signer in `bin/arq-local-validator/src/handoff/selection.rs` consumes the verified joint handoff. Its separate ML-DSA candidate signatures bind the committee and complete execution statement, including the parent and gas. The exclusive signing journal persists a height-wide execution lock before publication. The signer requires eight distinct matching selections, then independently checks eight prevotes before precommitting and eight precommits before issuing the Category 5 pair. The original four-seat threshold stays unchanged. Never restore a stale or incomplete signing journal.

Use the fresh instant trial described above. Run the following after the three workers finish. Check the 12 lock reports before settlement. The fleet checker counts all signed workload entries. The EVM replay separates the three burns from the 18 remaining transfers.

```sh
python3 -B ops/failover/check_fleet.py --threshold 8 --selection host0.log host1.log host2.log
node bridge/robinhood/evm/epoch/replay-fleet.mjs "$TRIAL/ledger" host0.log host1.log host2.log
node ops/failover/check-candidates.mjs "$OBSERVER_COPY" "$ANCHOR_CERT" "$NEXT_CERT"
```

The candidate check uses the release validator with the qwen-execution-v2 feature. It compares one local execution per seat index to a public certificate and verifies snapshot immutability. Never install the fixture constructor, synthetic proposal clients or repinned binaries on mainnet. The staging proposer assumes crash failures. The live service still needs a production transport and admission path with durable proposal recovery, identity provisioning, and an integrated test spanning the actual epoch transition. Signed selection alone cannot ensure progress if incompatible candidate locks are formed.

For the new Robinhood route, `bridge/robinhood/evm/epoch/boundary.mjs` decodes the Rust endorsement file and checks the pinned last and first blocks against local results. It assembles an unsigned guardian call only with eight distinct valid bridge authorizations. The guardian must check the on-chain member list and contract state. Binding and opening are separate actions. The old verifier cannot consume a successor burn and the original contract still accepts direct deposits. Do not permit an irreversible burn unless a compatible payout path is available.

### Restart during handover

Every local seat must seal its own signing journal, including seats whose endorsements are absent from the published bundle. After verifying the bundle, use `Successor::signer` on that same directory. It checks the local vote policy, first height and seat-specific handoff digest, holds the same exclusive lock and preserves the retirement record across new votes. The ordinary opener must continue to reject it. Replay missed blocks from a trusted checkpoint before voting. The signing directory and execution lock must travel together during recovery.

The ignored `joint_signers` test uses twelve temporary keys. It retires the first four after a precommit, enrolls eight new seats, and reopens each signing directory between selection, prevote and precommit. It exercises bad commitments, incorrect local keys, concurrent use, early execution, insufficient votes, retry and attempted rollback. It does not retire a live signer.

### Durable proposal recovery on a certified parent

`coordination.py` holds one SQLite record per seat and height. It stores the highest promise, accepted bytes and leader offer before returning a report. The digest includes the network, successor committee, height and parent in the report scope. A new proposer must use the highest accepted value in eight matching promises, even when idle execution would also succeed. The unmodified validator rechecks each proposed body on a local snapshot. The caller must supply a trusted parent, synchronize ledger advancement, and authenticate each report's sender directly. An unsigned report forwarded by a proposer is insufficient.

Create a journal only on first entry to a height. A missing journal during restart requires recovery. Keep records until the height has a verified commit and all local consumers have advanced. Never use a proposal report as a signature or a finality certificate. This crash recovery component and the signed selection primitive still require a combined live driver. A peer that violates the protocol can prevent progress.

To exercise the unsigned path, supply a copied snapshot directory with `anchor.json` from `anchor.mjs`, and the exact raw body extracted from its verified successor archive. Use a block with a successful nonempty payment batch. The test never calls the signing CLI.

```sh
python3 -B ops/failover/check_recovery.py target/release/arq-local-validator "$OBSERVER_COPY" "$BODY"
```

### Integrated handover rehearsal

The resident Rust worker verifies the signed transition and validates every successor archive from the checkpoint on each start. It takes the same exclusive seat journal lock as the old process. Its local control pipe supports stepping the current proposal and replaying an incoming certificate. It cannot choose a roster or change its own activation height. Each archived decision is checked against both the signatures and a fresh execution before committing to the local database. A partial write after archive publication can be recovered from that archive.

Build a new isolated chain with a fresh private directory. Do not use the trial binaries or keys on a live ledger.

```sh
python3 -B ops/failover/build_fleet.py "$TRIAL" 12 --threshold 8 --fresh --instant
python3 -B ops/failover/build_joint.py "$TRIAL/ledger"
python3 -B ops/failover/fleet_pack.py "$TRIAL/ledger" "$PEERS" "$PRIVATE_OUTPUT"
```

Run the three bundles as described above, then check all local audits and the independent cross-host checks.

```sh
python3 -B ops/failover/check_fleet.py --threshold 8 --joint --selection host0.log host1.log host2.log
node bridge/robinhood/evm/epoch/replay-fleet.mjs "$TRIAL/ledger" host0.log host1.log host2.log
```

The trial creates a synthetic old committee checkpoint after three registrations, repins only an isolated build and starts successor voting at height four. Its local fixture prepares all endorsements before distributing the sealed decision files. It tests process-group loss, candidate recovery, journal replay, transfers, burns and lossless archive recovery. There is no production RPC ingress in this harness. The fixtures do not implement production provisioning, large AI witness transport, live guardian signing or live settlement.

### Standby journals

Use the public export directory from the standby roster audit. The read-only validator subcommand `check-standby GROUP EXPORTS` validates the host's public vote, peer and strong keys, checks the roster pins and reports whether signing history exists. The one-time `initialize-standby` subcommand accepts the same paths and creates journals only for never-used groups starting at 4 or 8. It creates a marker first. A partial setup requires operator inspection. Never use initialization to recover a lost journal.

The test `python3 -B ops/failover/check_standby_init.py target/release/arq-local-validator "$EXPORTS"` runs entirely in temporary directories and needs only public keys.

### Late deposits at the original escrow

`node ops/failover/late-deposits.mjs HEIGHT BLOCK_HASH NONCE` starts after the last independently reconciled Robinhood block and its deposit counter. It verifies the chain and both block hashes, checks event order and scaling against the current counter and canonical receipts, and preserves the full recipient including any EVM alias. The RPC can prune historical state, so the original counter must come from a trusted reconciliation. Save reports outside public source and keep the last known checkpoint if a scan fails. A completed scan exits 2 for new deposits. Investigate those deposits before continuing. This read-only check cannot stop, refund, approve or credit a deposit.

### Handover and ingress checks

Use the same production build features for each preflight. A preflight directory contains a verified initial snapshot, its anchor.json, four-seat public policies under public/ and the next numbered certificate. The second argument below is that directory. The last directory contains public-1.bin and public-2.bin from the standby registration.

```sh
python3 -B ops/failover/check_transition.py target/release/arq-local-validator "$PREFLIGHT" "$EXPORTS"
PYTHONPATH=ops/failover python3 -B -m unittest test_ingress test_agreement test_peer
```

The read-only check compares a copied local tip with the previous state, execution of the original certificate and both pinned rosters. It rejects a mismatched height, root, key, signature or snapshot. Keep the production signing journals outside the drill.

The separate seal operation permanently retires a journal at a specific verified tip. It requires the local voting key and Category 5 credentials. A retained seat emits both release and acceptance records. The assembler verifies the old and new thresholds against the same commitment before it publishes a transition. Never seal while an old proposer can still run or while the new data path has not been exercised. After sealing, recover only forward from the exact same boundary and durable journals.

The peer identity script generates local TLS certificates and prints only the public certificates. The transport challenge checks the twelve expected certificate fingerprints in both directions. Transport identity provides no block authorization. Rust verifies the signed selection, precommit and Category 5 quorum independently. Keep peer endpoints, client keys and operational directories out of source control.

The ingress replay harness uses temporary transport identities with no signing keys. It compares preselected mainnet transaction bodies against executed four-seat certificates. The separate signed drill runs an isolated roster and intentionally stops groups of four. Neither drill accepts public RPC submissions.

### Verifying the shadow workers

On the secondary hosts the observer follows the old signed feed. Each seat receives only a read-only mount of compressed blocks. Install the model and base drop-ins on the preflight template and the observer. The observer also uses replay-observer.conf to select the same validator executable in its private mount namespace. The observer and preflight workers require access to the local model sockets. No signing material goes into the replay tree.

Capture the most recent 240 preflight journal messages on each secondary host in plain message format. Compare the two captures with a recent 50-block explorer response.

```sh
python3 -B ops/failover/compare_live.py blocks.json first.log second.log
```

The checker rejects gaps, stale workers relative to the sample, conflicting roots and claims that shadow processes are voting. It compares evidence from the captured interval. Independently verify a signed snapshot with anchor.mjs to check the current committee.

The payment dispatch exercise stages each transaction only at the four admission peers. Other proposers fetch it over authenticated transport. Each seat executes the selected transaction, verifies the archived certificate and writes a local receipt only after checking the committed state. The immutable receipt writer requires a locally verified archive and a local execution result. It does not authenticate arbitrary input. This exercise uses archived payments and deliberately excludes wallet keys and live submission.

### Successor receipts and RPC staging

Each resident successor worker stores a receipt under its own val-N/receipts/HEIGHT after verifying the certificate and committing the corresponding database state. Startup replay must reproduce existing receipts byte-for-byte. A conflicting receipt stops the worker. A missing receipt can be reconstructed from authenticated replay. The publisher can recover the envelope and local execution output without relying on the original proposal directory.

For isolated successor tests the admission service accepts an explicit `--successor` option. It requires a pinned epoch in proof_archive and access to the dispatch, coordination and fleet modules. The default service invocation remains unchanged. The bodies, pending and receipts directories belong to the admission account. The four ingress peers read the same bodies directory. The admission process reads the committed files of its local verifier. It must never consume remote receipts. The receipt reader checks the signed fields and relies on Rust for signature verification and VM execution.

The production handover used the continuous scheduler after the distributed staging runs. The results distinguish wallet integration in staging, local EVM replay and live observations.

### Continuous scheduler integration

The scheduler module shares finalization and the five-second clock with the signed test worker. It reads a root-controlled release containing the authorized first height, parent, transition digest, committee, clock, endpoint list and unique certificate pins. Each seat checks the bundle against the locally authenticated checkpoint before starting its resident Rust process. Peer reads are bounded to the current epoch through the next local height. The admission peers expose only bodies. The scheduler can propose an empty block if all four admission seats are unavailable. A node can resume by replaying a peer's fully signed block.

The maintenance policy checks proposals during selection, including values inherited from an earlier ballot. It keeps deposits and withdrawals disabled. Do not enable a bridge through this scheduler until witness verification and funding are established for the new route.

The continuous entry point runs separately from the finite outage controller. Its tests cover release mismatches, clock boundaries, parent-bound empty blocks, a simulated restart and bridge maintenance.

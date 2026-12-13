# Miner applications and validator seats

**Staging only.** Anyone running an initialized trial miner can submit a signed application. The trial gateway listens on loopback. No public service accepts mainnet applications, no fees are collected and no mining rewards are issued. The two successful candidates in the benchmark were generated for the test.

## Who can hold a seat

The committee still has four equal seats. Three distinct validators must sign with both ML-DSA-87 and SLH-DSA-SHAKE-256s, in addition to the existing precommit quorum. Work earns consideration for a seat. An admitted miner replaces one incumbent after the previous committee certifies a handoff. The [hybrid guide](hybrid-admission.md) explains the block sequence.

Each operator must have a stable, opaque, chain-specific identifier. The verifier must group all applications controlled by the same operator, including companies or nominees under common control. A second reservation for that ID fails in the database. Validators also enforce the limit during the first work block and at handoff. They rebuild the active IDs from the pinned founding identities and certified history during replay. Changing wallets, voting keys and peer keys cannot bypass the rule **if the verifier assigns the same ID**.

The test issuer only simulates this part. It can issue multiple IDs to the same person. All four founding identities are synthetic. Production has four validators on one host under common control. Assigning those keys four different IDs would defeat the policy. A transition needs independent operators for the other seats and independent control of their keys and infrastructure. Public enrollment stays off until a verifier and a migration process are chosen. See [John Douceur’s research on multiple identities](https://www.microsoft.com/en-us/research/publication/the-sybil-attack/).

## Application flow

1. A synchronized trial replica generates a signed application. Its public record binds the chain, wallet, peer and voting policies, both Category 5 public keys and a work nonce. The three ML-DSA-65 policies sign the application. Keep all secret files on the candidate machine.
2. The gateway verifies the signed request before storing it. Submitting the same bytes returns the existing receipt. A different signature for the same candidate cannot create a second queue entry. A candidate can check status using the public ID. Neither endpoint accepts identity documents, passwords or wallet backups.
3. Approval happens through a separate local process. The disposable issuer signs the applicant digest, operator ID, validity range and network with both Category 5 keys. The issuer public key is pinned in the trial build. No issuer endpoint exists on HTTP. A 64-height credential must cover the entire four-block window. A credential expires for admission purposes only. Removing an active validator requires a subsequent certified handoff.
4. The queue reserves one window per approved application in submission order. The first of three consecutive work tickets must include the signed operator credential. The nominee proves control of both Category 5 keys over the third share and certified history. Empty application windows preserve the existing seats.
5. A new voting identity becomes effective at the next height. The trial driver checks the current roster before marking its application active. The database serves only as the intake queue. It cannot authorize a vote.

## Reproduce the test

Use the ARQ root, cached Rust dependencies, the pinned toolchain and its x86_64-unknown-linux-musl target. The isolated runner needs a trusted staging SSH target with systemd, cgroup v2, Python 3 and SQLite. The package contains disposable private keys. Generate a new one for each independent test network. Keep it private.

```sh
umask 077
trial=$(mktemp -d)
python3 scripts/build-hybrid-trial.py "$trial/fleet"
sh scripts/run-hybrid-trial.sh "$trial/fleet/hybrid.tgz" ssh staging > "$trial/events.jsonl"
python3 scripts/check-enrollment.py "$trial/events.jsonl"
python3 -B ops/enrollment/test_gateway.py
cargo test --workspace --locked --release --features arq-local-validator/hybrid-trial
npm install --prefix miner
node miner/test-hybrid.cjs "$trial/events.jsonl"
```

The runner starts the HTTP gateway inside a temporary network namespace. It submits two standby requests and makes another 1,000 requests including 32 additional applications. The remaining requests test malformed input and retries. It closes and reopens the queue, checks eligibility, runs the handoffs and reloads the chain from archives. A separate replay tries a valid credential for an already seated operator under new keys. A missed deadline makes the checker exit unsuccessfully even when all transfers finalized.

## Using the local client

The harness demonstrates the entire exchange. For a manual run, use the matching trial binary, initialized candidate replica and a local staging gateway. The client accepts a signed public application from the trial binary. Only the local gateway at 127.0.0.1 port 7332 is supported. Applications do not carry any mainnet mining credit.

```sh
./arq-local-validator hybrid-apply STANDBY_ROOT 0 miner.application
python3 miner/enroll.py submit miner.application
python3 miner/enroll.py status PUBLIC_CANDIDATE_ID
```

The worker calls `POST /v1/applications` using an octet stream. The returned receipt has a candidate ID, status, assigned height or null, and a staging flag. Use `GET /v1/applications/ID` to retrieve it later. The default gateway is started from the disposable fleet directory by running `python3 gateway.py`. Never start the benchmark with production state.

## Boundaries

The work target is deliberately small. Replay and queue checks test key ownership and enforcement of supplied identities. They cannot detect dishonest issuance, collusion, ownership changes or the same person using unrelated credentials. The trial coordinator maps selected candidates to local standby directories. Real remote transport, automated failover and retention of queue history, issuer revocation, sustained uptime, operator review, privacy protections, independent networks and compatible wallet and bridge verifiers remain open work. The signed history scan currently grows with chain length.

[Final results and timing comparison](contabo-enrollment-2026-12-13.md) · [First full-load measurements](contabo-enrollment-serial-2026-12-13.jsonl) include all missed deadlines. The validator logs contain synthetic identifiers only.

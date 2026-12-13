# Miner admission on a disposable ARQ network

See [staging enrollment](validator-enrollment.md) for the current intake and operator credential rules. The original handoff experiment is described below.

The hybrid trial lets a synchronized miner take one of four voting seats. The outgoing committee approves each change, and the new validator starts at the following height. The public mining trial and mainnet have separate identities and no enrollment connection. There are no rewards or deposits in this experiment.

## A seat change

| Height in the first window | Who acts | What validators check |
|---|---|---|
| 4 | Four founders | The pinned Category 5 activation and the previous state root |
| 5–7 | One nominated standby | Three different challenges and signatures from the same wallet, peer and voting keys |
| 7 | The nominee | It signs the third submission and certified history with both Category 5 keys while validators process the block |
| 8 | Outgoing committee | The exact nominee, complete work window, dual proof of key ownership and handoff decision |
| 9 | Incoming committee | Seat 0 must now authenticate with the admitted peer, voting and Category 5 keys |

The trial advances the eligible seat every four heights. The second window runs at heights 9–12 for seat 1. Each standby starts with a separate genesis database and its own signing journal. It follows the chain by replaying the certified archives. The local coordinator moves the standby directory into the selected seat after the handoff. No outgoing secret is transferred.

These short windows and the 13-bit SHA3-256 target are for testing. A hash share provides evidence of work. It gives no voting weight on its own. A block can explicitly omit an application by including an empty ticket, which clears the pending attempt and preserves the active roster. An absent decision file, malformed ticket or invalid signature fails closed. A live implementation would need to omit late or invalid submissions before proposing a block.

## What is signed

The job seed binds the chain, height, parent state root and all five candidate identities. A miner searches the same SHA3-256 input used in [the trial miner](../miner/work.js). Its wallet, peer and voting keys each sign the work digest. The candidate proves possession of both ML-DSA-87 and SLH-DSA-SHAKE-256s keys over the final share and the preceding certified history. Reusing an enrolled or retired identity, including either Category 5 key, is rejected.

The trial keeps the existing precommit certificate and requires at least three distinct Category 5 votes. Each Category 5 vote carries both signatures. The V3 archive records the admission bytes alongside the transfer batch. The precommit block identifier and the Category 5 roster field both bind the committee, history and ticket. A handoff is signed by the current roster. Catch-up and auditing derive each subsequent roster from verified history, starting at the pinned activation. A new process cannot select its committee by editing a list of public keys.

The Category 5 requirement covers validator finality and the candidate's proof of key ownership. Native transfers and the existing peer and precommit identities use ML-DSA-65. The work puzzle makes no claim of quantum resistance.

## Running the test

Use the repository's pinned Rust toolchain, cached dependencies and x86_64-unknown-linux-musl target. From the chain directory, create a fresh private directory for every network. Supply a trusted SSH target with systemd, cgroup v2 and Python 3. The benchmark runner streams the package into a temporary service that cannot access the network or production data directory.

```sh
umask 077
base=$(mktemp -d)
python3 scripts/build-hybrid-trial.py "$base/fleet"
sh scripts/run-hybrid-trial.sh "$base/fleet/hybrid.tgz" ssh staging > "$base/report.jsonl"
python3 scripts/check-hybrid-trial.py "$base/report.jsonl"
node miner/test-hybrid.cjs "$base/report.jsonl"
```

The build package contains disposable private keys. Never publish it or attach a live key. The last command uses the local wallet extension build dependencies to rerun all six searches with the public miner engine. It checks share compatibility. The trial service itself performs full certificate verification.

The feature-gated validator implements these commands for a synchronized replica. In each command, ROOT is its private test workspace and SEAT is the rotating target index. The harness demonstrates the complete file exchange in [contabo-hybrid-trial.py](../scripts/contabo-hybrid-trial.py).

| Command after arq-local-validator | Purpose |
|---|---|
| `hybrid-init ROOT SEAT -` | Initialize a new journal and display the public candidate identifiers |
| `hybrid-job ROOT SEAT -` | Export a public seed and wallet address for a trial miner |
| `hybrid-mine ROOT SEAT SHARE [NONCE]` | Search locally or check an externally supplied nonce and sign a work submission |
| `hybrid-seal ROOT SEAT PROOF SHARE` | Prove control of both Category 5 keys during the third challenge |
| `hybrid-handoff ROOT SEAT TICKET PROOF` | Verify the proof against the completed window and prepare the handoff |
| `hybrid-check ROOT SEAT TICKET` | Run admission checks without writing a block |
| `hybrid-status ROOT SEAT -` | Verify the membership history and report the active public identities |

## Limits before real enrollment

This pilot uses a coordinator to nominate one candidate per window. An operator can control multiple keys. The work test cannot establish independent ownership or continuous uptime. Two colluding seats would exceed the four-seat committee's one-fault assumption. Public admission needs an agreed selection policy, operator diversity checks, much longer observation, turnover limits, and a response to inactivity or equivocation.

A separate deployment across independent hosts must exercise authenticated remote transport, clock drift, delayed messages, partition recovery and persistent signers. The prototype uses local sockets and shared round files. It scans prior certificates on every startup. Long-running nodes need verified membership checkpoints, sustainable storage and longer load tests. Wallets, the bridge verifier, receipts and the explorer must verify changing rosters before any coordinated mainnet upgrade. The mainnet build retains its pinned roster. The hybrid feature rejects the production chain.

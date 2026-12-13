# Randomized validator committees

ARQ's staging build draws four distinct miner applications from up to twelve entries. It accepts no personal information and needs no identity issuer. Each winner must qualify for a particular seat. The four outgoing validators keep voting until each handoff is certified.

**The draw limits an application to one seat. A single operator can submit several applications with independent keys.** That distinction matters with four validators. Two seats can block a three-vote quorum and three seats can supply one. Public mainnet enrollment stays closed.

## Follow a rotation

The test uses a 24-block cycle starting at height 5. At five seconds per block that is two minutes. The table uses the first cycle's heights.

| Height | What validators check |
| --- | --- |
| 5–8 | Up to three applications per block. Each includes a work proof and signatures for the mining wallet, peer and voting keys. Reject duplicate applications, repeated keys and previously seated keys. |
| 9 | Freeze the sorted candidate IDs together with the chain ID, height and previous state root. Each incumbent stores a fresh 32-byte value privately and signs a hash commitment bound to that context and its seat. All four commitments enter certified history. |
| 10 | Check each opening against its commitment. Hash the context and the four openings in seat order. Rank candidates by SHA3-256 of the ranking domain, seed and candidate ID, breaking ties by ID. Take the first four. |
| 11–12 | Allow the selected replicas time to catch up. Applications have closed. |
| 13–16, 17–20, 21–24, 25–28 | Each winner submits three consecutive work proofs bound to its candidate ID, height, chain and preceding state root. At the fourth height the nominee proves control of both Category 5 keys. The current committee certifies the handoff. |
| 17, 21, 25, 29 | Successful nominees begin voting for seats 2, 3, 0 and 1 respectively. Each new committee includes the winners already seated. |

A missing contribution can cancel the draw. The committee can certify an empty ticket, retain incumbents and keep producing blocks. A failed work window preserves that seat. No alternate winner or second draw is available in the same cycle. An incumbent who learns the outcome before releasing its opening can still withhold it to delay turnover.

The existing precommit quorum and three distinct Category 5 endorsements remain required. Each endorsement requires both ML-DSA-87 and SLH-DSA-SHAKE-256s. Mining shares and application signatures alone carry no voting rights. The 13-bit work target is deliberately small for the trial. It provides little protection against mass registration.

## How many seats can one operator win?

For a uniform draw without replacement, there are 495 possible groups of four among twelve entrants. An operator with three entries appears at least twice in 117 groups and three times in nine groups. The following probabilities assume every winner qualifies and all four handoffs finish.

| Entries controlled out of 12 | At least two seats | At least three seats |
| ---: | ---: | ---: |
| 1 | 0% | 0% |
| 2 | 9.09% | 0% |
| 3 | 23.64% | 1.82% |
| 4 | 40.61% | 6.67% |
| 6 | 72.73% | 27.27% |

The [risk calculation](committee-risk.json) includes 100,000 deterministic simulated draws as a cross-check. Each seat_counts array lists outcomes from zero to four seats. These figures describe one completed draw. A coordinator that censors applicants, incumbent withholding or selective handoffs can change the odds. An operator that fills all twelve places can win the entire committee.

## Contabo results on 13 December 2026

The [completed run](contabo-committee-2026-12-13.jsonl) used an isolated network on a single server, with eight CPU equivalents and a 4 GiB service limit. All four validators derived the same winners. All four winners took their seats. The run processed 108,000 disposable transfers in 26 scheduled five-second slots, about 831 transfers per second including the quieter application phase.

| Phase | Blocks × transfers | Slowest block from scheduled start | Slowest including catch-up |
| --- | ---: | ---: | ---: |
| Applications and draw | 8 × 1,000 | 3.582 s | 4.279 s |
| Qualification and handoffs | 16 × 5,000 | 4.082 s | 4.927 s |
| Seat 3 offline, then catching up | 1 × 10,000 | 3.677 s | 4.985 s |
| All four voting again | 1 × 10,000 | 4.004 s | 4.004 s |

The driver prepared upcoming batches in parallel. It measured finalization from each scheduled slot boundary, then timed replica catch-up separately. No block missed its target. The last two slots exercised a load of 2,000 transfers per second for ten seconds. Longer runs and remote validators could yield different results.

Only 15 milliseconds remained after the slowest catch-up. In an earlier run the returning replica finished 29 milliseconds into the next slot, although the block landed on time. That run stopped during the negative tests because the driver requested an early opening from a replay copy with no signing key. The completed run asks an active signer before the first application block and checks the exact rejection.

All four archive audits and a separate replay from height 4 reached the same height-30 state root. All 14 rejection cases passed, including altered openings, duplicate entries, unauthorized handoffs and damaged Category 5 certificates. The service peaked at 3.18 GiB of memory. The default, issuer-based and randomized Rust builds passed 45, 49 and 49 tests respectively.

To check the published data locally, run `python3 scripts/check-committee.py docs/contabo-committee-2026-12-13.jsonl` from the repository root.

## Reproduce the trial

From the ARQ root, use the pinned Rust toolchain, cached dependencies and the x86_64-unknown-linux-musl target. The trusted staging host needs systemd, cgroup v2, Python 3 and a compatible x86-64-v3 CPU. The package contains disposable private keys. Keep it private and separate from production.

```sh
umask 077
trial=$(mktemp -d)
python3 scripts/build-hybrid-trial.py "$trial/fleet" --draw
ARQ_TRIAL_BATCH=5000 ARQ_TRIAL_PEAK=10000 sh scripts/run-hybrid-trial.sh "$trial/fleet/hybrid.tgz" ssh staging > "$trial/draw.jsonl"
python3 scripts/check-committee.py "$trial/draw.jsonl"
python3 scripts/check-committee.py --risk
cargo test --workspace --locked --release --features arq-local-validator/random-committee
npm install --prefix miner
node miner/test-hybrid.cjs "$trial/draw.jsonl"
```

The [Rust draw logic](../bin/arq-local-validator/src/hybrid/draw.rs) checks certified inputs. The [independent transcript checker](../scripts/check-committee.py) recomputes commitments, rankings and work from public values. It checks the reported audit roots and timings. The log omits private keys and full blocks, so verifying every signature requires running the isolated validators again. The [miner check](../miner/check-hybrid.js) reproduces the twelve shares with the browser miner's work engine.

The host runs all processes over local sockets. The test coordinator chooses which applications to include. A production design still needs open intake, protection against flooding and selective withholding, testing across independent hosts, and bounded replay costs as membership history grows. The public miner earns no validator rights or rewards from this experiment.

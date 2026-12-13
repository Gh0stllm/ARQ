# ARQ hybrid admission on Contabo · 13 December 2026 IST

The final run rotated two synchronized miners into the four-seat committee. It processed **140,000 individually signed native transfers in 70.0001 seconds**. Each of the four funding accounts signed 2,500 transfers per block to a common receiver. Each round used fresh nonces. The committee kept the three-of-four threshold, the precommit certificate and both ML-DSA-87 and SLH-DSA-SHAKE-256s signatures per Category 5 vote.

| Trial and event log | Transfers | Blocks finalized within slot | Slowest finalization | Rejections checked |
|---|---:|---:|---:|---:|
| [Mixed load](contabo-hybrid-ramp-2026-12-13.jsonl) | 68,000 | 14/14 | 4.021 s | 13 |
| [Full load, serial admission](contabo-hybrid-serial-2026-12-13.jsonl) | 140,000 | 10/14 | 5.354 s | 17 |
| [Parallel execution](contabo-hybrid-overlap-2026-12-13.jsonl) | 140,000 | 13/14 | 5.086 s | 20 |
| [Proof verified at handoff](contabo-hybrid-final-2026-12-13.jsonl) | 140,000 | 14/14 | 4.645 s | 22 |

The first full run missed deadlines at heights 7, 11, 12 and 13. Overlapping candidate work with execution left one miss at height 7. In the final implementation the nominee signed the third share and the preceding certified history during the third work block. The outgoing validators required and verified both signatures at handoff. The candidate could only start signing blocks after that decision was certified.

## Five-second schedule

Each deadline was measured from the scheduled start, including any delay from the previous slot, batch generation, mining, signature verification, consensus and durable writes. This is a slot target. Actual commit times vary. Standby catch-up is measured separately and can extend into the next slot. A fixed aggregate rate alone would have hidden the misses in earlier trials.

| Height | Transfers | Active votes | Admitted miners voting | Finalized by | Including catch-up |
|---:|---:|---:|---:|---:|---:|
| 5 | 10,000 | 4 | 0 | 3.507 s | 4.239 s |
| 6 | 10,000 | 4 | 0 | 4.001 s | 4.828 s |
| 7 | 10,000 | 4 | 0 | 3.912 s | 4.717 s |
| 8 | 10,000 | 4 | 0 | 4.645 s | 5.503 s |
| 9 | 10,000 | 4 | 1 | 4.343 s | 5.332 s |
| 10 | 10,000 | 4 | 1 | 4.341 s | 5.115 s |
| 11 | 10,000 | 4 | 1 | 4.143 s | 4.934 s |
| 12 | 10,000 | 4 | 1 | 3.641 s | 4.486 s |
| 13 | 10,000 | 4 | 2 | 3.572 s | 3.572 s |
| 14 | 10,000 | 4 | 2 | 4.058 s | 4.058 s |
| 15 | 10,000 | 4 | 2 | 3.676 s | 3.676 s |
| 16 | 10,000 | 4 | 2 | 3.688 s | 3.688 s |
| 17 | 10,000 | 3 | 2 | 3.557 s | 4.459 s |
| 18 | 10,000 | 4 | 2 | 3.656 s | 3.656 s |

Mean finalization was 3.910 seconds from the scheduled start. Catch-up crossed the five-second mark at heights 8, 9, 10. The two nominees began voting at heights 9 and 13. The empty nomination window at heights 13–16 preserved membership. At height 17 the test deliberately left seat 3 offline. Both admitted miners and seat 2 finalized the block. Seat 3 replayed it and participated again at height 18.

## Integrity and limits

All four archives independently replayed to the same root. The harness checked all four nonces and the receiver balance. Another replica replayed from height 4 to height 18 with rejection checks interleaved. Cases included an early vote, forged work, reuse of a share or identity, a missing or substituted nominee proof, stripping a handoff, a retired voter, corrupted signatures from either scheme, duplicate votes and a certificate with only two Category 5 votes. The final verified root was `63c434a6535a7124dbcf31da95a06a294f7f94d5c2fd2e9afdb7e3763dd0c08b`.

This was a temporary network with generated keys, local sockets and shared proposal files on one 12-vCPU machine. The systemd service had an eight-CPU quota, a 4 GiB memory limit and isolated networking. Peak cgroup usage including file cache was 3,731,615,744 bytes. The final Linux validator SHA-256 was `17269d67bab470ca61c71810af8039d623f696f976fa9698c72c4c5269ab0e0a`. The first two measurements reused the initial disposable fixture. Later revisions used fresh fixtures.

These measurements cover short controlled runs. They exclude geographic latency, public submission traffic, long-term archive storage and independent operator selection. Production retained its existing committee. See the [admission protocol and reproduction guide](hybrid-admission.md) for the remaining gates.

A separate read-only check found all four production validators and the idle producer active. Each production block at heights 47,647–47,686 listed all four seats. The 39 proposal intervals averaged 5.00011 seconds, ranging from 4.98001 to 5.01201 seconds.

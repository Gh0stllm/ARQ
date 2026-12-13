# Contabo validator enrollment trial · 13 December 2026

Two independently generated miner replicas replaced seats 0 and 1 on a **disposable** network. The applicants began voting at heights 9 and 13. They were controlled by the same test harness, with synthetic credentials. The experiment verifies enforcement of one active seat per issuer-assigned ID. Real-world ownership verification remains unresolved.

## Applications and seat ownership

The test sent two applications through a loopback HTTP gateway. A further 1,000 requests took 5.479 seconds. These included 32 additional signed applications, 775 retries and 193 malformed requests. The registry contained 34 applications. Only the original two received approval. The gateway rejected tampered signatures, oversized or malformed requests, an incorrect network and an attempted approval over HTTP.

The mock issuer intentionally signed credentials for two different sets of miner, network and voting keys under one operator ID. The queue rejected the second reservation. The test then issued the second miner a distinct simulated ID. In a separate archive replay at height 9 the driver substituted the valid duplicate-ID credential for the second miner. The validator rejected the request without changing its ledger. Separate storage tests exercised competing approvals, expired credentials and failed nominations.

## Five-second blocks

| Test | Native transfers | Elapsed | Blocks within deadline | Slowest finalization |
|---|---:|---:|---:|---:|
| [Serial preparation](contabo-enrollment-serial-2026-12-13.jsonl) | 140,000 | 73.344 s | 1/14 | 9.818 s |
| [Overlapping preparation and replay](contabo-enrollment-2026-12-13.jsonl) | 140,000 | 70.0001 s | 14/14 | 4.624 s |

The first HTTP test attempt stopped on a Python naming error before any candidate handoff. After the client fix, serial workload generation fell behind during standby catch-up. The revised driver starts signing the next batch after the previous commit, while the standby replays the certified block. It generates every transfer inside the timed run. Both measured trials used the same disposable fixture and validator binary. Neither changed the five-second schedule, quorum, work requirements or signature verification. The intake stress and block load ran in separate phases. The timing excludes initial registration, reviewer processing and the post-run audit.

Each scheduled slot carried 10,000 individually signed transfers. Four equal seats required a precommit quorum and at least three distinct pairs of ML-DSA-87 and SLH-DSA-SHAKE-256s signatures. At height 17 both admitted miners and seat 2 finalized a block with seat 3 offline. Seat 3 replayed the block and resumed voting at height 18.

| Height | Signers | Finalized from scheduled start | With standby catch-up |
|---:|---:|---:|---:|
| 5 | 4 | 4.454 s | 5.452 s |
| 6 | 4 | 4.071 s | 5.172 s |
| 7 | 4 | 3.878 s | 4.892 s |
| 8 | 4 | 3.631 s | 4.866 s |
| 9 | 4 | 3.637 s | 4.623 s |
| 10 | 4 | 3.601 s | 4.695 s |
| 11 | 4 | 3.980 s | 5.139 s |
| 12 | 4 | 4.624 s | 5.773 s |
| 13 | 4 | 4.256 s | 4.256 s |
| 14 | 4 | 3.918 s | 3.918 s |
| 15 | 4 | 3.863 s | 3.863 s |
| 16 | 4 | 3.735 s | 3.735 s |
| 17 | 3 | 3.459 s | 4.483 s |
| 18 | 4 | 4.100 s | 4.100 s |

Catch-up ended after the slot deadline at heights 5, 6, 11, 12. Its slowest finish was 5.773 seconds. This is a short single-host benchmark using local sockets, shared files and a temporary service with an eight-CPU quota and 4 GiB memory ceiling. Peak cgroup usage including file cache was 3,745,787,904 bytes. It does not establish capacity across independent hosts or over extended operation.

## Verification

All four full archive audits and the replay from height 4 converged at height 18. The harness checked sender nonces and the receiver balance. The event log contains 27 named rejection checks. The six work shares were also reproduced with the JavaScript miner engine.

- Final root `0999cb79b301cf6bfe579f28fe9c1f17840d73ac2cdbe1d993402d02c4e484a2`
- Validator SHA-256 `6e1d9a7669d7977f633932f6f44693db067861d144e789c77ff298d122cfe560`

During a separate read-only production check, all four validators and the idle producer were active. Heights 53,198–53,237 all reported four seats and `ARQ_CAT5_BLOCK_V1`. The observed mean proposal interval was 5.00011 seconds.

See the [enrollment guide](validator-enrollment.md) for reproduction steps and limitations.

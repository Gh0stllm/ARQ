# Contabo staging results · 14 December 2026

## Scope

One machine, four worker processes, four private ledger directories, four mutually authenticated peer endpoints and a disposable validator roster. This is a crash and partition test. It does not establish tolerance of a physical host outage or Byzantine liveness under competing proposals.

The host used a transient service with its own network namespace, temporary storage, a four-CPU quota and a 2 GiB limit. Workload order was pinned independently of the delivery path. Each seat executed the payment and required both a legacy quorum and Category 5 quorum. Each Category 5 vote used ML-DSA-87 and SLH-DSA-SHAKE-256s. No production credentials or live transfers were used by the trial.

## Failures found

1. The original 2–2 partition placed both candidate suppliers together. The other pair could not issue prevotes. The revised setup puts a valid candidate on each seat at that height and checks all four prevotes, absence of precommits and absence of a commit on either side.
2. After a long partition, scheduling from each process's own finish time left peers out of phase. In the 40 ms delay trial, all four histories audited correctly but the timing assertion failed. Ordinary completion intervals reached 7.91 s and the slowest observed worker at height 32 took 7.059 s including catch-up. The corrected scheduler uses a shared starting epoch and rejoins a five-second boundary after replay. A hint about a pending vote can affect when a peer wakes but cannot authorize a vote or commit.

## Timing method

A normal interval measures the third observed local commit at height H minus the third at H−1. Heights 20 and 21 are reported separately because the deliberate loss of quorum delays height 20 and the next slot resumes on the shared clock. The five-second target applies while a quorum exists. Tests require normal intervals between four and six seconds and active voting work below five seconds outside the forced stop. These are staging regression thresholds, not timing guarantees.

## Rerun with common slot boundaries

Tested source [9359d4a](https://github.com/Gh0stllm/ARQ/tree/9359d4a1b6e83b67388fe6350a378c884f5a305b/ops/failover). The 35 40 run passed with a synthetic 40 ms delay per fetch. The same disposable fixture was reused to compare timing changes. Only one trial was active at a time.

| Measurement | Result |
| --- | --- |
| Category 5 test blocks | 32, heights 4–35 |
| Signed test transfers | 64 |
| Third-commit interval, 29 ordinary intervals | 5.0025 s mean, 4.4350–5.5330 s |
| Deliberate 2–2 partition and first post-heal interval | 13.9289 s and 5.8495 s |
| Longest active vote work outside the forced stop | 3.0192 s |
| Archive replays across all workers | 36 |
| Full-history audits | Four passed and agreed on every height |
| CPU time, elapsed time and service memory peak | 273.345 CPU seconds, 172.699 s, 132.5 MiB |

The resulting state root on each seat was `c4a5c66c54b633061752b306357fa668872487bdb08962031cb0aa6cddbc298e`. The isolated seat could not finalize alone. Three seats continued during the 3–1 split. The longer outage required six sequential replays. Truncating the archive, changing a signature and duplicating a seat each failed the detached audit. Restoring the original passed.

A separate read-only mainnet sample at heights 70,998–71,073 overlapped the experiments. All 304 pairs of signatures verified against the pinned roster. The 75 proposal intervals averaged 5.00193 s. Public proposal times and test worker completion times measure different events.

## Lossless archive measurement

On the same 76 public certificates the concatenated input SHA3-512 was `31c81160c8e66d06575a259a43cb2fed67074a8dcf3d0d7b2899a7768a1061a5d0f260b3566bca3f345a8c761bd73f9830d7e9b621183259303e59cb6d2fa49b`. Public download after signature verification matched the staged input. The comparison uses compressed byte lengths excluding filesystem overhead.

| Method | Bytes |
| --- | ---: |
| Original | 12,061,751 |
| Zstandard level 1, single stream | 12,059,079 |
| Zstandard level 9, single stream | 11,967,769 |
| Zstandard level 19, single stream | 11,841,303 |
| XZ level 6, single stream | 11,965,332 |
| Per host, Zstandard level 9 in segments of up to 16 blocks with two data and two parity pieces, including manifest | 6,028,151 |

Plain Zstandard level 19 saved 1.83%. The segmented design used 50.02% less space per host relative to four complete copies. Total storage across all four hosts is still about two full copies. Today's shared-disk hard links already retain two physical copies of identical archives. No comparable 50% savings on that disk are implied.

All six pairs per segment reconstructed the exact inputs across five segments. Median in-memory reconstruction took 28.6 ms and the maximum was 44.688 ms, excluding remote fetches and signature checks. One corrupted and one unavailable piece were tolerated together. Controls rejected a single piece, too few healthy pieces, a modified manifest and swapped pieces. A separate command-line restore from parity pieces alone matched all 16 input files. No source files were pruned.

## Three-machine test with 12 validators

The December 14 distributed test ran on three separate Contabo instances with four disposable seats each. Each group connected directly to the other hosts over mutually authenticated TLS. No Mac vote or traffic relay was needed. This exercised the fixed-order transfer workload with a nine-vote threshold in both signature systems. See the [checked results](distributed-results.json) and [reproduction steps](README.md#twelve-validators-on-three-hosts).

| Test | Observed result |
| --- | --- |
| Payments and blocks | 41 signed transfers in 21 Category 5 blocks at heights 4–24 |
| Normal cadence | Mean 5.0118 s, range 4.7095–5.7899 s across 14 intervals |
| Stop all four workers on the first host for 10 s | Finalization paused. The next two intervals were 12.7991 s and 7.1711 s. |
| Repeat on the second host | 12.5355 s and 7.4078 s |
| Repeat on the third host | 12.7970 s and 7.1803 s |
| Stop one seat per host | The remaining nine seats committed heights 19 and 20. All three returning seats replayed both. |
| Final audits | All 12 histories agreed across 252 seat-height records. The workers recorded 33 certificate replays in total. |
| Compression | All six recovery pairs per machine restored their exact local sample, 18 checks total. Distribution of shards across machines was not exercised. |

The timing measurement is the ninth observed local commit. Normal timing excludes the three blocked heights and the first interval following each recovery. No interval is omitted from the JSON. Three stopped voters leave nine. Four stopped voters leave eight. With four seats per machine, losing one whole machine therefore stops finalization. The test simulated a host outage by stopping the four staging processes together. It never rebooted a production server. A potential fourth independent machine with one additional full voter would leave 9 of 13 available after any single machine failure. That topology has not been deployed or tested here.

A separate public mainnet check during the rehearsal verified all 108 dual-signature votes on 27 consecutive blocks from 72,718 to 72,744. The 26 proposal intervals averaged 5.00194 s and ranged from 5.00102 to 5.00702 s. Mainnet remained on its previous roster.

## Eight votes on three Contabo servers

The second distributed rehearsal used twelve disposable seats with four per host. We selected eight for each certificate threshold. Mainnet kept its existing four-validator configuration. The three hosts communicated directly. No computer outside those hosts voted or relayed messages. See [all 20 intervals and archive sizes](eight-vote-results.json).

| Check | Result |
| --- | --- |
| Signed workload | 41 transfers across 21 Category 5 blocks |
| Four stopped on host A | Eight seats certified heights 7 and 8. Intervals were 5.0272 and 5.1411 seconds. |
| Four stopped on host B | Eight seats certified heights 11 and 12. Intervals were 5.0940 and 5.0502 seconds. |
| Four stopped on host C | Eight seats certified heights 15 and 16. Intervals were 5.5403 and 4.6900 seconds. |
| Five stopped across three hosts for ten seconds | Seven seats produced no precommit or block. Finalization resumed after recovery. The intervals were 12.5326 and 2.4584 seconds. |
| Timing | The eighth completion averaged 4.9976 seconds between heights across 18 intervals, including all three single-host outages. Only the two intervals in the preceding row are excluded. |
| Replays and recovery | All 12 histories agreed across 252 records. There were 55 replays. All 18 local archive pair recovery checks passed. |
| Service peak memory | 159.9, 154.7 and 153.4 MiB on hosts A, B and C respectively |

Each single-host test stopped four processes for 11.5 seconds. None of the servers was rebooted. Recovery from two pieces was tested separately on each host. The reported shard size is the manifest plus one of four pieces. Keeping all four pieces adds redundancy and storage overhead.

This test covered a silent failure with fixed proposals. Two eight-vote certificates can overlap in just four seats, all held on one host. A host that equivocates can therefore undermine safety. The offline enumeration covers all 495 minimal signer sets. The local voting test also checked three heights where seven votes failed to finalize, followed by eight successful votes and four replays per height.

During the distributed run, the public explorer returned 29 consecutive mainnet blocks at heights 73,001 through 73,029. The receipt verifier checked 116 Category 5 votes against the pinned mainnet roster. The 28 proposal intervals averaged 5.00222 seconds and ranged from 5.00001 to 5.00401 seconds. This observation covers the rehearsal window only.

## Replay from a signed mainnet checkpoint

On 14 December 2026 three Contabo hosts replayed [21 finalized blocks](checkpoint-results.json) in isolation. The input was a copy of the ledger at height 73,103 and the original signed payment batches at heights 73,104–73,124. The four original public voting policies and the Category 5 roster matched both pinned hashes. The offline verifier checked 88 ML-DSA-65 precommits and 88 paired ML-DSA-87 and SLH-DSA-SHAKE-256s votes across the checkpoint and those successors. The copied state root matched the signed checkpoint. No payment was submitted again.

The test used 12 disposable validators and an eight-vote threshold. Each of the 252 local state results matched the original sequence. The SHA3-512 digest of the ordered roots also matched the reference history. All 45 transfers were already on chain. The rehearsal accepted only these 21 historical bodies and state roots. It had no production signing keys, competing proposals or live admission.

| Condition | Eighth local completion intervals |
| --- | --- |
| Four processes stopped on A | 5.0978 and 5.2166 seconds |
| Four processes stopped on B | 5.2793 and 4.9023 seconds |
| Four processes stopped on C | 5.1727 and 4.9704 seconds |
| Five processes stopped across A, B and C | 12.6192 seconds to resume and 7.3672 seconds to the following completion |

The 18 intervals that retained at least eight voters averaged 4.9881 seconds and ranged from 4.7701 to 5.2793. All 18 local two-piece recovery checks passed. Each reported piece size includes the manifest. No pruning or cross-host shard placement was performed. All three transient services exited successfully and the staging listeners closed. During this run 29 consecutive live blocks at heights 73,150–73,178 carried 116 verified Category 5 votes. The 28 mainnet proposal intervals averaged 5.00176 seconds and ranged from 5.00101 to 5.00801 seconds.

### Activation remains pending

The current mainnet producer uses a single local submission lock and waits for four local snapshots. The distributed replay has a predetermined proposal for each height. It cannot replace live transaction admission, proposal selection or recovery from a failed proposer. The production handover needs to bind the final old height and state root to the new committee and roster, preserve earlier proofs, provision independent signing journals, and serve the same activation record to every verifier. A rollback after signing a new height must preserve its decisions.

The Robinhood lockbox uses an immutable verifier. A direct read at Robinhood block 137,684,779 confirmed both original pins in the verifier bytecode. The offline [compiler](../../bridge/robinhood/evm/epoch/build.mjs) produces a candidate for a separate lockbox. Its threshold function passed all 4,096 masks in a local EVM. This covers vote counting only. Full burn proof verification, gas measurement, reconciliation of pending advances and existing backing, route migration and relayer testing are still required before deployment. No bridge contract, balance or live validator was changed.

The [certificate verifier](../../evm/epoch-certificate.mjs) checks both legacy and Category 5 votes. Its synthetic 12-seat test includes signer indices 4–11, an invalid parent, duplicate voters, short sets, corrupted signatures and epoch mismatch. The optional archive reader defaults to the original roster. Live wallet builds and the funded bridge require their own upgrade.

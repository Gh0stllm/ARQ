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

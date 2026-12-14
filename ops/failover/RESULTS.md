# Mainnet activation and Contabo tests · 14 December 2026

## Mainnet activation

At height 79,124 all four original validators agreed on the checkpoint. Four release endorsements and twelve acceptance endorsements passed verification. The first eight-of-twelve block was 79,125. Its Category 5 certificate includes seats 0, 1, 2, 3, 5, 6, 8 and 10. The Node.js verifier independently checked the public certificates for 79,124 through 79,126 and the signed handover.

All twelve services ran across three hosts, four per host. At 79,151 all reported the same state root with zero service restarts. Archive checks verified the first compressed certificate on each of the eight secondary seats. The original server continued archive deduplication. The Qwen monitor checked twelve consecutive intervals before signing service resumed.

The [explorer sample](mainnet-sample.json) includes 27 blocks from 79,125 through 79,151, with 62 transactions and all twelve seats represented across the reported Category 5 signer lists. The 26 intervals between published block timestamps averaged 5.000702 seconds and ranged from 4.979009 to 5.020009 seconds. The planned changeover interval was 89.23017 seconds and is reported separately. These timestamps are local receipt observations. A host outage was deliberately exercised only in staging.

The public bridge remains paused. No escrow change, bridge settlement or validator key export was part of activation. Historical results and pre-activation status statements below describe earlier builds.

## Initial staging scope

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

## Fresh transfers and changes of proposer on three Contabo hosts

The fresh-payment builds have three separately funded disposable clients, one per host. Each transfer is signed after the proposal opens. Only the three bootstrap registrations exist before startup. The 12 validators hold separate databases and vote journals. The transaction amounts and hashes are absent from the initial bundle. Every fresh run uses new keys and a new test chain ID.

In the first run two hosts resumed before a third host finished its minority assertion. The harness failed, so that run cannot count as evidence of a seven-vote halt. The revised test checks every surviving seat for a promise, no selected candidate, no precommit and no archive before the scheduled restart. The checker rejects inspections outside the shared interval with only seven seats online.

The [first complete run](fresh-unpaced.json) passed history and signature checks but failed the timing gate. At height 15 the eighth completion took 5.9654 seconds after its predecessor. The next interval was 3.7806 seconds. A recovered proposer could publish early after a slow predecessor. This result is retained as a failure. The three bundles for this attempt remain restricted to root with the services stopped.

The [paced run](fresh-paced.json) retained the four-to-six-second ordinary timing gate and added a publication phase inside the disposable Rust validator after the two certificate systems verify. Each nominal five-second slot allows four seconds for proposal selection, execution and voting before publication. A late quorum is never backdated. Across the first 14 intervals including proposer failures and whole-host process outages, actual completion spacing was 4.9985 to 5.0015 seconds. Seven seats could not finalize. The two recovery intervals were 12.6944 and 6.4871 seconds. The remaining four intervals varied from 4.3592 to 5.6411 seconds because the publication time for a given height had already elapsed. Mainnet retained its four original signers. The public receipt check verified 112 votes for 28 live blocks at heights 73,379–73,406. Their mean proposal interval was 5.00220 seconds.

These trials use one local client per host and simulated lost offers, along with actual stops of each four-process test group. The ordinary timing statistic includes individual and host proposer failures. It excludes only the loss of quorum and the first recovery interval. A single compromised host can still equivocate with four seats. Anyone who controls the common administration key can also administer all three hosts. This is a test of crash recovery. Neither the administration model nor the proposer protocol establishes independent Byzantine security.

### Prepared identities and bridge pilot

The two new hosts each generated four inactive signer sets. Each set contains an independent voting policy, network identity and Category 5 key pair. Only public files were exported. The active host's four public voting policies and four Category 5 keys matched the checked-in binary rosters byte for byte by SHA-256. The resulting [twelve-seat public digests](standby-roster.json) have no activation height. Inactive signer backup, possession checks and operational recovery still require verification. The fresh-payment runs use entirely different disposable keys.

The [local bridge experiment](../../bridge/robinhood/evm/epoch/README.md) exercised a real eight-signature verifier against a synthetic burn. A local treasury moved two of eight mock tokens from an original-style lockbox into a new shared pool, retaining six on the original route. Three simulated operators could submit a two-approval advance. One approval failed, the wrong route failed, seven paired votes could not release backing and eight completed the reimbursement. An independent accounting test exercised two routes with simultaneous balances. No funded mainnet contract took part.

The active chain still requires the existing four-key receipt path. Before a switch, integrate the new producer with live admission including all supported transaction types, authorize a single transition record, preserve historical verification, and exercise outage recovery with independently backed up production signers. Coordinate the new escrow, burn route, wallet proofs, public RPC, deposit importer and relayer. Current generation of test transfers and fixed-height fault injection must stay out of production. A null activation height is deliberate.

### Final recovery rehearsal on three Contabo hosts

The [final timing log](fresh-results.json) records 21 newly signed transfers across 21 heights. All 12 disposable validators converged on the same history and state root. Each host in turn lost its four staging processes for 11.5 seconds. Eight validators certified two heights per outage. The test stopped validator processes and left the virtual machines running. Seven scheduled proposer replacements covered missing leaders and partial delivery. All 18 ordinary completion intervals, including those failures, averaged 5.0000 seconds and ranged from 4.9983 to 5.0027 seconds.

Stopping five seats left seven votes and halted finalization as required. The halt and first recovery intervals measured 12.5550 and 7.4461 seconds. Aligning publication to the shared slot schedule after recovery brought the last four intervals back to 4.9990–5.0004 seconds. The run included 26 replay operations. All 18 two-piece combinations across the three hosts recovered the archives. The archive sizes in the timing log describe encoded storage and the two pieces needed for recovery. They do not measure a compression ratio.

During the rehearsal a separate read-only check verified 112 Category 5 votes across mainnet heights 73,425–73,452. The mean public proposal interval was 5.00101 seconds with a range of 5.00001–5.00201 seconds. The four active mainnet signers were unchanged.

### Mixed transfers and instant bridge burns

The [mixed run](instant-bound-results.json) used three new disposable clients and simulated initial wrapped balances. We stopped all four staging processes on each Contabo server in turn. Each outage covered a signed burn and a payment with exactly eight voters. The surviving proposers chose the three burns after their slots opened. Across 21 heights all 12 histories agreed on 18 fresh native transfers and three burns, including after 27 replay operations. All 18 archive restoration checks passed using the Zstandard and erasure coding pipeline. The 18 ordinary intervals averaged 5.0000 seconds and ranged from 4.9987 to 5.0010 seconds. Seven seats halted. The two exceptional intervals measured 12.7119 and 7.2892 seconds. These tests stopped processes and kept the virtual machines running.

At the same time, a separate public check verified 100 Category 5 signatures at production heights 73,920–73,944. The public proposal interval averaged 5.00251 seconds and ranged from 5.00101 to 5.00701 seconds. The four live signers were unchanged.

The [escrow replay](../../bridge/robinhood/evm/epoch/replay-fleet.mjs) checked the three Contabo burn certificates after the run on one local machine. Temporary verifier builds pinned the disposable chain. Each set of eight local bridge keys excluded the simulated failed host. The local EVM used test deposits, a mock token and the 10 / 1 / 2 GH0ST limits. After the simulated one-time roster binding, releases used 242,383, 208,180 and 208,168 gas. The 563,828, 75,102 and 50,166 base units reached the exact fixture address once each. The [earlier gas sample](instant-results.json) predates the one-time binding check. Neither sample measures network time to payout.

The new host-local bridge identities are independent of these test keys. The ten-token limit is a ceiling on new escrow deposits. It does not draw from the legacy reserve. The current operator, wallet and importer still point to the original escrow. The test builder fixes three burn heights and substitutes test genesis balances. The public admission service, mixed production traffic, restart recovery across the roster boundary and a signed change of validators still require a separate production integration. A staging result cannot authorize the transition.

### Escrow-specific state and restart rehearsal

The [separate accounting run](instant-accounting-results.json) used a new test chain, separate simulated balances for the pilot, original fast and instant routes, and test-only initial credits. Native payment senders issued 18 fresh transfers and three fresh instant burns. All twelve state histories matched after 25 replay operations. The first proposal failed over at least once in each of the three host-group outages. Eight seats completed the two affected heights in each outage. All 18 archive reconstruction combinations passed.

Across the 18 ordinary intervals the eighth reported commit arrived every 5.0000 seconds on average, ranging from 4.9973 to 5.0023 seconds. Deliberately stopping five seats led to a safe halt and intervals of 12.6702 and 7.3295 seconds around recovery. Separate mainnet observations at heights 74,065–74,089 verified 100 Category 5 votes with a 5.00134 second mean proposal interval. No live validator process was interrupted.

The three signed burns were verified offline against the disposable committee and replayed against an isolated mock escrow. They paid the exact test beneficiary once each. The local release transactions used 242,383, 208,156 and 208,168 gas. This test did not measure live payout latency or exercise a production signer network.

The ledger tests checked restart before and after an instant withdrawal, rejection of repeated deposits and burns, and preservation of the legacy balance. Both existing EVM return and transaction tests passed with disposable accounts on a local copy of the public snapshot at height 74,060. They exercise the original EVM route. The new native deposit path is disabled in production. No new bridge block height is authorized by these tests.

### Three-host repeat, 14 December 2026

The [first rehearsal](contabo-rehearsal.json) and [clean repeat](contabo-repeat.json) each produced 21 Category 5 test blocks from 18 fresh transfers and three burns. Each run stopped one group of four validator workers at a time on the three Contabo machines, exercised proposer replacement, deliberately withheld a fifth vote and then checked catch-up across all twelve histories. The machines and network links stayed up. Replays numbered 26 and 31. Every pair of four erasure-coded shards restored each compressed archive on each machine.

Both sets of 18 ordinary intervals averaged 5.000 seconds. The first range was 4.9984–5.0021 seconds and the repeat ranged from 4.6013 to 5.4020 seconds. The deliberate seven-seat interval and following recovery took 12.6789 / 7.3207 seconds and 12.6228 / 7.3773 seconds respectively. These are measured quorum times, including jitter.

Service-manager status output interrupted the first encoded exports. The archived copies were verified after removing the interleaved status messages. Quiet export and strict length and encoding checks passed on fresh certificates in the repeat. Each run collected eight test approvals per burn on the surviving hosts. Six mock payouts succeeded exactly once on a local EVM. No live escrow was used.

The [handoff verifier](../../evm/epoch-handoff.mjs) tests the joint certificate on disposable keys. Mainnet still needs the production signer and transport implementation, historic replay through the boundary, mixed traffic and bridge compatibility. The staging builder replaces genesis. Never use its binaries or keys for mainnet. With the 4/4/4 assignment, a single host signing twice can supply the four votes shared by two conflicting quorums of eight.

## Three-host replay from block 76,932

On 14 December 2026 the two additional hosts started as non-voting mainnet observers at [block 76,932](https://explorer.arq.fyi/v1/blocks/76932). Both replayed the next 30 blocks with identical roots. After independent restarts, each continued from its persisted state. A second comparison at heights 76,973–77,021 found matching roots for all 49 blocks. All four original seats appeared in each certificate reported by the RPC. The 48 proposal intervals averaged 5.0022 seconds and peaked at 5.0071 seconds rounded up. The observers rely on the original RPC for certificates. They supply no votes during a mainnet outage.

For the [isolated replay](contabo-replay-76932.json), the offline checker verified 88 precommits and 88 Category 5 votes on the anchor and 21 successors. Twelve disposable validators re-executed 40 historical transfers through height 76,953 on three Contabo hosts. Each group of four processes was stopped for 11.5 seconds in turn. The other eight seats completed two heights during each outage. All twelve histories matched, including 56 catch-up replays. Each group's compressed archive passed all six two-fragment recovery tests.

The 18 ordinary intervals averaged 4.9878 seconds, ranging from 4.6698 to 5.4871. With five processes offline, the remaining seven stopped as required. The affected intervals measured 14.3422 and 5.8517 seconds. This exercise used a fixed sequence of already-finalized transfers and disposable keys. Production voting stayed on the original committee. Neither live bridge withdrawals nor public model execution were part of that replay.

## Joint handoff rehearsal on three Contabo hosts

The [second run](contabo-joint-76932.json) used a disposable outgoing committee and 12 disposable successors. Every seat checked the outgoing and incoming endorsements on the same checkpoint, re-executed all 21 blocks and matched the archived mainnet state root at 76,953. This covered 40 recorded transfers. No live signing journal was opened. The production verifier rejected the disposable committee.

During each of three simulated outages, four validator processes were offline on one host while the other eight completed two heights. Seven votes could not advance the chain. The affected interval took 13.9942 seconds and the next took 5.9043 seconds. The remaining 18 intervals averaged 5.0111 seconds and ranged from 4.5099 to 5.7509 seconds. There were 52 catch-up replays. Each host recovered its compressed archive from every pair of four fragments.

These results cover a historical workload and process failures. They do not establish live proposal safety, full host isolation, mixed AI and payment performance, or withdrawal compatibility after rotation. Two eight-seat quorums can share just four seats, all on one host. A malicious host signing both histories can defeat that safety assumption.

## Legacy bridge snapshot

At ARQ height 77,194 the original reserve ledger had six deposits, zero spendable wGH0ST and 0.000741726 wGH0ST in fees. At Robinhood height 137,876,976 the old contract held 6.000005981 GH0ST of backing and reported 5.999264255 GH0ST in outstanding advances. The difference matched the recorded fees exactly. The new escrow was empty, paused and had no enrolled activation height.

The [payout check](legacy-payouts.mjs) at Robinhood height 137,881,396 matched all six indexed ARQ burns to the exact recipients and amounts in six successful Robinhood transfers. The 5.999264255 GH0ST already reached recipients. Reimbursement of the reserve remains outstanding. This comparison neither settles the advances nor prevents new arrivals.

## Three-host candidate selection and bridge trials

[Two independent disposable ledgers](contabo-selection.json) each completed 21 blocks. Each carried 18 newly signed transfers and three burns. The coordinator withheld or partially distributed the initial proposal at four heights. On three other heights it stopped all four validator processes on the proposed leader's server. The other eight completed two heights per outage. With only seven seats online the chain stopped. All 12 histories agreed after recovery. Every host recovered the compressed archive from each of six possible fragment pairs.

| 14 December 2026 | Signed selection | Full successor signer |
| --- | ---: | ---: |
| Local locked votes / catch-up replays | 227 / 25 | 216 / 36 |
| Ordinary intervals | 18 | 18 |
| Mean interval in seconds | 5.0003 | 5.0003 |
| Range in seconds | 4.8622–5.1403 | 4.4240–5.5781 |
| Deliberate seven-vote halt interval | 13.1474 s | 13.2509 s |
| Next interval | 6.8480 s | 6.7493 s |

The first build exercised the extra durable selection lock. The second also used the new prevote and precommit checks and the successor dual-signature path after the disposable bootstrap at height four. Each build pins test public keys in a separate source copy. The committee, host credentials and client balances were disposable. Slot timing includes a scheduled publication wait. These short tests measure neither sustained mixed traffic nor Byzantine resilience.

Each burn collected eight remote test signatures during a different four-seat outage. A subsequent local EVM replay with a mock token and simulated clock verified all six releases, exact recipients, amounts, retry safety and duplicate rejection. No Robinhood mainnet release was attempted.

A separate read-only test at mainnet block 77,389 reproduced the certified result from a copied 77,388 snapshot with each of 12 seat indices. These were local executions of one historical batch. During the second trial both nonvoting observers matched 49 mainnet blocks from 77,457 through 77,505. The 48 mainnet intervals averaged 5.0018 seconds.

## Unsigned proposal recovery at height 77,389

Each of the three Contabo servers separately ran the unmodified Linux release validator with qwen-execution-v2 on a private copy of the same certified parent at 77,388. Each process simulated twelve proposal journals with networking disabled. Each of three simulated proposer group losses forced the replacement leader to recover the original 10,453-byte payment batch instead of a valid idle alternative. The tests covered all 495 eight-seat subsets for each of the three cases per server. Snapshot hashes were unchanged. Wrong parent, sender mismatch, duplicate seat, stale promise, inconsistent stored body, damaged payload, and seven-seat acceptance were rejected.

The last runs took 0.600, 1.009 and 0.565 seconds for the entire local suite on the three hosts respectively. These times exclude networking, consensus and finality. No signature or payment was requested. The earlier distributed runs above used a separate proposal driver. An integrated rollout remains pending.

Both read-only observers matched all 50 explorer roots at heights 77,610 through 77,659. The average proposal interval was 5.0018 seconds. These were four-seat mainnet blocks.

## Resident validator and joint checkpoint

[Two three-host runs](contabo-joint-service.json) used different synthetic chains and keys. The second was rebuilt from source. Each started from a disposable checkpoint with a synthetic four-seat release and successor endorsements. No production voter signed the transition. A separate isolated service on each host ran four validator processes. Every seat used the resident Rust service, independently verified the joint proof and replayed the successor history.

| Measurement | Run 1 | Fresh build |
| --- | ---: | ---: |
| Blocks | 21 | 21 |
| Signed transfers / burns | 18 / 3 | 18 / 3 |
| Local votes / catch-up replays | 218 / 34 | 214 / 38 |
| Ordinary intervals | 18 | 18 |
| Ordinary mean, seconds | 4.9996 | 5.0002 |
| Ordinary range, seconds | 4.6280–5.3843 | 4.5877–5.4194 |
| Deliberate seven-vote halt, seconds | 15.0003 | 14.9922 |
| First recovery interval, seconds | 4.9988 | 5.0000 |

Each group of four stopped in turn for 11.5 seconds. The remaining eight finalized two heights per outage. Separate seven-voter checks rejected progress. Four withheld or partially delivered proposals required leader changes. Both signature checks, all twelve tip and replay comparisons and reconstruction from each of the six fragment pairs passed on each host. The six burns were later settled in a local EVM with mock deposits using eight approvals per withdrawal. There was no on-chain Robinhood binding, unpause or payout.

Earlier attempts included a lost SSH session, a stall after block 11 when seats scheduled different next slots, a missing module in the per-seat package, and timing failures of 3.3683 and 6.7321 seconds. Slot timing now uses the selection window, late recovery schedules the next start together with publication, and offline peers have independent retry delays. The original four-to-six-second staging gate was retained. These short tests do not establish a maximum for every block.

The running four-seat mainnet and its two nonvoting observers agreed on 49 consecutive roots through height 78,097. Observed proposals averaged 5.0014 seconds. This is separate from the test traffic. The distributed test transport, proposal sources and contract addresses remain staging-specific. Mainnet still needs authenticated live ingress across hosts, coverage of EVM and AI execution and bridge witnesses, and a coordinated release with a verified activation boundary.

### Bounded proposal transport and handover checks

The [archived mainnet exercise](contabo-ingress.json) used a signed snapshot at 78,184 and 18 consecutive four-seat certificates through 78,202. Twelve isolated processes across three hosts selected the recorded bodies, ran candidate execution and replayed the original certificates. All 216 roots matched the independent verifier. The mean time from scheduled selection to local replay and compression was 161.43 ms, with a maximum of 359 ms. These timings exclude live signing. Payloads covered 1–3 transfers. Each zstd reconstruction matched the original bytes. Small signed records expanded slightly under zstd.

The [signed transport exercise](contabo-signed-ingress.json) used temporary keys and a separate chain. All twelve histories agreed across 21 blocks. The three server outages each left eight active workers. Seven workers halted until recovery. Eighteen ordinary intervals averaged 5.0001 seconds, ranging from 4.6647 to 5.3556. The deliberate minority interval lasted 15.0033 seconds. This measures the five-second target with scheduling jitter.

Each of three Linux hosts independently passed the read-only handover check on the 78,185 copy with all twelve seat indices and rejected nine malformed cases. No production journal was sealed. These exercises do not certify operation of the paid RPC, cross-host inference, deposit proofs or the publisher through a live handover.

### Continuous mainnet replay

All eight additional processes on the two new hosts started at a verified height of 78,425. They independently executed the block bodies, verified the current committee certificates and checked readiness for the successor at each height. Seats 7 and 11 restarted during the check. All eight agreed at height 78,475 with state root `026e5a6b1100829da23a4baf9d32c08fa75a6404c153fb59c474df30fe689f21`. These processes have no voting keys. Mainnet was still on the original four-seat epoch at this checkpoint.

The [transport check](contabo-transport.json) covered all 132 directed connections with pinned identities. The [model check](contabo-runtime.json) compares the GPT-2 output hash and Qwen timing for two historical answers on each new host. Four parallel workers per new host each reproduced both 120-token outputs. The longest 20-token step took 3,274 ms, excluding consensus and publication. Model files and the compressed feed are mounted read-only inside the services.

The [49-block comparison](contabo-live-standby.json) covered heights 78,486 through 78,534, including the staged restarts of both non-voting observer services. All 392 worker roots matched the public feed. The mean proposal spacing was 5.0011 seconds. A fresh, independently checked certificate and snapshot at 78,536 still carried four legacy and four Category 5 signatures.

The [payment dispatch replay](contabo-dispatch.json) staged admitted bodies on one host. Remote proposers retrieved them through authenticated peer reads. All 216 workers across 18 heights and 12 seats matched the independent reference after replay, local receipt publication and compression checks. The measured average was 145.5 ms and the maximum was 205 ms. This excludes live signing and client delivery. The initial test stopped because two hosts referenced an admission-only variable in the compression test. The corrected run checked against the original archive after selection on every host.

### Signed receipt recovery and server loss

The [three-host receipt run](contabo-signed-receipts.json) used an isolated chain, twelve disposable validators, an eight-vote threshold and fresh signed submissions. Each worker compared its committed local receipt with the chain, height, transaction hash, success flag and root. All twelve replayed the resulting 21-block history successfully. The run covered 213 voting paths and 39 catch-up paths. Successive four-seat outages left eight voting seats. With just seven seats available, finalization stopped until quorum returned. That interval lasted 15.0067 seconds. The 18 ordinary intervals averaged 5.0001 seconds and ranged from 4.4667 to 5.5344 seconds.

The [simultaneous mainnet sample](contabo-live-receipts.json) matched all eight non-voting replicas to 49 public heights. Proposal intervals averaged 5.0013 seconds and peaked at 5.005 seconds. The independently checked certificate at 78,597 had four Category 5 signers. The restart test used the resident successor service on staging. The new wallet admission and publication adapters have local tests. Running them together through production scheduling, AI, EVM and compression recovery remains outstanding.

### Qwen monitor across the transition

A separate verifier accepts 8–12 distinct successor seats against the release-pinned public key digest. The original four-key mainnet path remains strict. The successor branch was compiled separately for the disposable chain with that fixture's roster digest and verified the three signed eight-vote certificates at heights 7, 11 and 15. The release binary rejected those fixture certificates. Duplicate, short, altered claim and altered signature cases failed. The original branch verified the four public signatures from mainnet height 78,597. No successor mainnet signature was produced. Ten monitor, projection and model-layer tests passed locally.

The guard, producer and signing service need to be installed together with the public successor key file, proof profile and shared guard_health module. Existing service installations remain on the original epoch.

### Pacing during failover

The initial receipt test produced two ordinary intervals outside the Qwen guard's 4.5–5.5 second range. Moving the scheduled publication point from 4,000 to 4,400 ms into the same five-second slot allowed more time for elections. The [repeat run](contabo-paced-receipts.json) completed all 21 staging blocks, with all twelve seats replaying the signed history. Ordinary intervals averaged 5.0006 seconds and ranged from 4.8128 to 5.1811 seconds. The minority stop was deliberate. The [concurrent live sample](contabo-live-paced.json) averaged 5.0015 seconds. The four original signers certified mainnet block 78,667.

The continuous scheduler shares the tested finalization loop. Its integrated launch and recovery with production traffic remain unverified. The 82 local Python checks include a simulated restart, both wallet admission paths, explorer records, AI health, placement and quorum tests. All 15 Rust consensus and validator checks passed. An unsigned empty proposal for the successor of the 78,597 snapshot matched the Rust preview and all twelve seat-index executions. This exercise used a local copy. No new signing authority was enabled.

### Continuous scheduler, wallet and publication

The [integrated run](contabo-continuous.json) started the continuous scheduler on twelve disposable seats distributed four per host. The first block carried a signed transfer. Four more requests entered through the wallet admission socket protocol at heights 5, 6, 21 and 23. All four returned the committed transaction hash. The fixture used a local socket pair and a temporary height-three handover. It changed the first-height and staging file owner checks only in the disposable build.

Each group of four stopped for 11.5 seconds. Eight seats certified two blocks during each outage. All twelve histories, receipts and uncompressed certificate bytes checked out after recovery. The seven-seat interval lasted 15.0003 seconds. Other intervals ranged from 4.979 to 5.016 seconds. The explorer publisher reconstructed all 21 heights after the run. These tests exercised native transfers and idle slots, with 252 compression round trips. They did not use real deposits or mainnet keys.

### Compressed recovery

A [second integrated run](contabo-compressed.json) rotated each host out while two hosts retained only two recent raw successor records per seat. The secondary seats checked zstd decompression against the complete bytes before removing each older raw file. All twelve independent audits reproduced the final root, including replay directly from compressed archives. Four signed wallet requests returned verified receipts and the publisher reconstructed 21 blocks. Normal intervals averaged 4.9994 seconds. The separate EVM round-trip test used a copied mainnet snapshot at height 78,964 and disposable balances.

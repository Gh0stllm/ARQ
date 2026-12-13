# Qwen payment-block endurance test

This run uses fresh keys, the isolated ARQ EVM trial and four Category 5 validators on the Contabo host. No production signer, mainnet database or external network is accessible inside the test unit. The service has six low-priority CPUs, a 4 GiB memory limit, an 840-second lifetime and a dependency on the mainnet timing guard. The runner stops on a staging deadline miss.

## Results • 13 December 2026

The [ten-minute log](trial.jsonl) covers **64,978 payments in 120 scheduled blocks**. All 120 finished before the next five-second slot. The 60 shared blocks retained every payment slot and added 55 bytes each. Replaying the identical payments without the attachment from each prior state gave the same gas and resulting state root in all 60 cases. All four audits agreed at height 125. Changing a byte of the signed root failed replay, and replaying the original succeeded.

The checker verified 224 AI signatures across 28 archived answers and reconstructed all 590,028 inclusion paths. The other 590,000 paths were synthetic load. No live conversations were published. The six-CPU staging workload ran on the same host as mainnet.

| Staging workload | Blocks per condition | Mean without / with proof | 95th percentile without / with proof |
| --- | ---: | ---: | ---: |
| All workloads | 60 | 2.668 / 2.654 s | 3.640 / 3.806 s |
| Native, 1–3 transfers | 39 | 2.513 / 2.475 s | 3.042 / 2.981 s |
| Native, 100–10,000 transfers | 19 | 2.960 / 3.029 s | 4.591 / 4.415 s |

The all-workloads row includes two EVM pairs. The 95th percentile uses the nearest rank. With 19 samples that is the maximum. Tree construction averaged 22 ms over all attachments. The slowest shared block took 4.415 s.

### Mainnet observations

Across 60 matched pairs, the average last-commit delay on mainnet was 3.324 s alongside payment-only staging slots and 3.317 s alongside staging slots with a Qwen commitment. In 29 of the 60 pairs the latter was slower. All matched proposals were within 155 ms of their corresponding staging slot start. These observations do not isolate Qwen as the cause of the overall change under load.

| Mainnet metric | Before | During | After |
| --- | ---: | ---: | ---: |
| Complete blocks | 40 | 128 | 24 |
| First and last heights | 60857–60896 | 60898–61025 | 61027–61050 |
| Mean proposal spacing | 5.0004 s | 5.0001 s | 5.0010 s |
| Mean proposal to last commit | 3.152 s | 3.310 s | 3.141 s |
| 95th percentile to last commit | 4.010 s | 3.845 s | 3.687 s |
| Longest public update interval | 6.418 s | 6.021 s | 6.015 s |

The observer verified all four Category 5 vote pairs at each of 194 consecutive heights in [part 1](mainnet-01.jsonl) and [part 2](mainnet-02.jsonl). Heights 60897 and 61026 straddled the window boundaries. The 24 complete recovery blocks span about two minutes.

**Mainnet remains unchanged.** Proposals held their cadence, but average local commit latency increased by 158 ms during the run and returned close to baseline afterward. The extra validator fleet on the same machine is a confounding factor. The small native workload showed no slowdown in staging, while the mixed staging workload had a 165 ms higher 95th percentile with attachments. Repeat the comparison on a separate host running the production payment path to isolate the attachment cost. No new proof records were added to the public explorer. The [local receipt viewer](../../../../../sites/explorer/qwen/) is available for signature and sample inclusion checks.

## Design

- Start 120 blocks at five-second intervals. Each workload runs twice, with the order of the payment-only and Qwen cases alternating from pair to pair. The initial [16 slots](../) include standard and protected EVM payments and up to 10,000 native transfers. Four additional cycles cover one to three payments and repeated bursts of 100, 500, 1,000 and 3,000 transfers.
- Time each slot from its scheduled start through four validator commits, including tree construction, preview and database snapshot copy. Signing payments and creating the AI responses happen outside the timed window. The first batch uses 28 archived questions and answers verified against the two original AI rosters. Other batches use 10,000 synthetic hashes each.
- Check the original signed payment bodies again from their exact pre-block snapshots without the commitments. Compare state roots and gas. Verify every inclusion path, audit all four archives, compare snapshots, account nonces and balances, and check that a changed commitment fails replay.
- Reverify both signatures from each of the four mainnet seats at each observed height. Compare complete blocks before the isolated unit starts, during its full run including audits, and after it exits. The first and last partially covered blocks are excluded from window statistics. Last local commit time is estimated from the latest of the four archive file timestamps. It does not measure the time from a wallet tap to confirmation.
- Match each scheduled trial slot to a mainnet proposal within one second. Compare complete pairs only. This helps distinguish the cost of running the second validator fleet from the incremental effect of adding the receipt commitment. Both services share a host. These measurements cannot establish causality or guarantee a future mainnet latency bound.

## Repeat

Follow the [private bundle instructions](../) and use a fresh directory for each run. Add the environment variable below when starting the temporary unit. Leave the keys and archive out of source control.

```sh
ARQ_ENDURANCE=1 sh ops/qwen/anchor/shared/run.sh "$PRIVATE_RUN_DIR/shared.tgz" ssh "$TRIAL_HOST" > "$PRIVATE_RUN_DIR/trial.jsonl"
```

Run the [read-only observer](../../observe.py) with the installed guard on the host in contiguous chunks of at most 100 heights. Combine the records in order into mainnet.jsonl in the same directory. Capture at least 30 complete blocks before the test and at least 20 after the audits. Run the following checks from the repository root with the ai-certificate example built.

```sh
python3 ops/qwen/anchor/shared/endurance/test_report.py
python3 ops/qwen/anchor/shared/endurance/report.py "$PRIVATE_RUN_DIR"
```

The report verifies archived AI signatures, reconstructs paths, checks consistency of the recorded audits and recomputes the measurements. It uses the host observer's record of mainnet verification. The original Category 5 certificates are available via the explorer's block finality endpoint.

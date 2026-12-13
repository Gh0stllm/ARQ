# Stopped rehearsal

The [archive](upload.jsonl) completed. The first [payment-only slot](slots.jsonl) used 5.431 seconds including drift. The second deferred inference again. Neither slot included model output. After two consecutive deadlines a completed result arrived in the third slot. A rehearsal assertion expected a corrupt worker result on a fixed ordinal even though the earlier work was still pending when the injection would have been scheduled. It stopped before proposing that third block. No complete inference or replay is claimed for this ledger.

The [guard observations](guard.jsonl) cover 54 consecutive mainnet blocks from 63745 through 63798. All had four votes. The maximum interval was 5.00601 seconds. The staging miss remains part of the record.

The [corrected test schedule](../../../safety/faults.py) now injects faults after consumed worker results and preserves them through deadline deferrals. A mismatch still aborts the run. The regression test exercises multiple consecutive deferrals. The verifier, payment path and signature rules are unchanged. A rerun requires a separate ledger and fresh keys.

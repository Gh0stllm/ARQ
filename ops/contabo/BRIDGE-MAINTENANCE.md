# Planned bridge maintenance

Install the matching RPC, wallet, bridge and admission builds before scheduling a pause. The marker is local to the admitting server. Confirm the active service imports the reviewed fleet module. Only one admission host is supported by this control. If another host accepts client requests, fence it as well before changing the roster.

On the admission host, the administrator runs `python3 bridge_maintenance.py pause`. The command waits on the normal submission lock, then creates a durable root-owned marker. A pre-existing marker from another maintenance procedure must be reconciled manually. The RPC reports `bridge_paused` on the status endpoint and `bridgePaused` through `arq_bridgeConfig`. Require both reports and check the deployed apps before proceeding. A missing field stops new approvals on the updated clients.

The submission service checks native registrations and burns, plus the executed destination for standard, protected and typed EVM requests. A committed pending return can finish via the internal scheduler. Status, receipts, advances, credits for deposits already sent and ordinary payments remain available. A wallet prompt opened earlier may still be signed. An external wallet or contract can call the original Robinhood escrow directly. It has no pause method. No local maintenance flag prevents such deposits.

Before a handover, reconcile both event indexes to current heads, replay outstanding jobs, check pending returns, refresh the signed snapshot and run the reserve and payout audits. Check late arrivals again. Do not retire the original signers with an unsupported outstanding balance or an unresolved direct-deposit route. A matching snapshot alone is insufficient.

Before any retirement, reverting a planned pause uses `python3 bridge_maintenance.py resume` after confirming the existing route is healthy. After retirement never restore earlier signer journals or resume traffic on a mismatched route. Confirm the replacement guardian binding, separate unpause, signer and relayer health, a real end-to-end payment, the exact epoch in each release, and the handling of legacy and EVM users. Recheck both public indicators once admission reopens.

Run the local checks from the repository root.

```sh
PYTHONPATH=ops/public:ops/contabo python3 -B -m unittest test_bridge_maintenance test_evm_admission test_admission test_evm_rpc
```

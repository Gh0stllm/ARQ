# ARQ V2 batching trial · 13 December 2026 IST

The isolated Contabo fleet committed **200,000 native ARQ transfers in 100.00015 seconds**. Twenty scheduled slots started five seconds apart, each carrying 10,000 fresh transactions. All finished before the next slot. The final checks independently replayed all four archives and compared the resulting roots, sender nonces and destination balances. A deliberately corrupted signature failed preview.

| Per-block work | Mean seconds | 95th percentile | Slowest |
|---|---:|---:|---:|
| Generate and sign | 0.779 | 0.833 | 0.852 |
| Preview | 0.630 | 0.681 | 0.685 |
| Four validator processes through durable commit | 2.696 | 2.803 | 3.109 |
| Whole slot workload | 4.105 | 4.278 | 4.532 |

All four seats verified individual ML-DSA-65 transfer signatures and retained the existing voting quorum and both ML-DSA-87 and SLH-DSA-SHAKE-256s for Category 5. The benchmark used one funded test sender, one receiver, a fresh pinned genesis, disposable keys, a shared local round file and authenticated Unix sockets. The 12-vCPU host assigned an 8-vCPU quota and 4 GiB memory limit to a network-isolated transient service. Its peak cgroup use including file cache was 4,078,260,224 bytes. The first ramp attempt exposed a V1-only preview reader. The corrected [ramp](contabo-batch-ramp-2026-12-13.jsonl) committed 86,100 pre-signed transfers with four successful audits before the [timed trial](contabo-batch-sustained-2026-12-13.jsonl). Runs began from the same disposable fixture. The Linux validator SHA-256 for the single-sender run was `a164e97b2fdb9cca1337287c2d2c0cf64d4515c95e8d877b5fc0c8c5b8a363bc`.

## Four sending wallets and recovery

The [second timed run](contabo-batch-mixed-2026-12-13.jsonl) committed 120,000 transfers in 60.00016 seconds. Each of four test wallets contributed 2,500 transfers per block to one receiver. All 12 slots finished within five seconds. The slowest took 4.080 seconds including signing and preview. Cgroup peak usage was 2,711,465,984 bytes.

A fresh process with a copy of the fourth seat’s pre-commit database rejected a corrupted SLH-DSA certificate without changing the reported state. It replayed the valid last block in 1.272 seconds and reached the committed root. All four independent archive audits reached the same root at height 16. Each sender nonce and the receiver balance matched. This tests one-block catch-up from a snapshot. Live crash recovery during sustained submissions still needs testing. The four-sender validator SHA-256 was `38f15a9fc8b7739f7424e6b7f37da1c55aac011db66a69306163d0b86a3bbd75`. Each trial used its own disposable validator roster. Local tests covered the encoding function used by the later pack-batch command. The Contabo workload generator built the batches directly.

## Limits and release gates

Production stayed on V1. A concurrent live sample from heights 47,183–47,282 showed four seats throughout, averaging 5.00017 seconds with a 5.661-second maximum interval. These trials exclude internet client traffic, RPC admission, publisher indexing, geographically dispersed validators, live network faults and extended operation. The public submission route retains its original limits. After both trials the production validator and idle services were active. All 30 blocks at heights 47,437–47,466 contained four seats, with an average interval of 4.99977 seconds. Future rollout requires coordinated activation, a durable multi-sender queue, receipt support, restart tests at scale and sustainable historical storage.

One full archive measured 34,921,800 bytes. Two copies at 17,280 blocks per day require 1,206,897,408,000 bytes/day before round data, indexing or snapshots. Available disk was about 562 GiB, less than 12 hours at that load even counting only those two copies.

## Reproduction

Use `python3 scripts/build-batch-trial.py NEW_PRIVATE_DIRECTORY` with the pinned Rust toolchain, offline dependencies and x86_64-unknown-linux-musl installed. Keep the generated disposable trial package private. Extract only inside an isolated temporary Linux workspace. Run `python3 contabo-batch-trial.py` there with twenty arguments each equal to 10000, cgroup v2 and the limits above. The worker rejects the production chain. Production validator builds default to V1. The large-batches feature is for staging.


For the four-wallet run, add `--multi` after the new directory name and supply twelve arguments of 10000 to the trial runner. To assemble a separate local candidate from signed files, build the staging validator with `--features large-batches` and run `arq-local-validator pack-batch DB NEW_FILE SIGNED_ENVELOPE...`. Pass envelopes in execution order with sequential sender nonces. The tool previews against a snapshot and writes a new file without submitting it. V2 accepts 4 to 10,000 transfers and at most 36,000,000 encoded bytes. The original small batch encoding remains available.

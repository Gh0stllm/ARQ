# Helix v13 • B300 recursive proving results

**The fastest verified pair took 175.534 seconds.** Its [223,514-byte root](receipts/wideparallel/v13-99999-100000.stark) authenticates blocks 99,999–100,000, including 16 legacy precommits and 16 paired votes. The two child proofs ran concurrently, followed by a recursive merge. The result verified on the pod and separately on the Mac using the original verifier. No live chain connection was used.

## Same two blocks, same GPU, same guest

| Method | Seconds including rechecks | Speed vs sequential | Evidence |
|---|---:|---:|---|
| Two leaves followed by a join | 326.851 | 1.00× | [Baseline](B300.md) |
| One direct batch | 325.754 | 1.00× | [Batch](receipts/paired-direct/v13-99999-100000.stark) |
| Concurrent leaves, then join | 283.277 | 1.15× | [Timings](parallel.json) |
| Larger segments, sequential leaves and join | 201.287 | 1.62× | [Timings](wide.json) |
| Larger segments, concurrent leaves and join | 175.534 | 1.86× | [Timings](wideparallel.json) |

The combined change cut elapsed time by 46.3%. Increasing the segment cycle limit from 2²⁰ to 2²² and the Keccak limit from 2¹⁷ to 2¹⁸ reduced the number of segments for block 100,000 from 65 to 16. That block alone took 97.947 seconds with rechecking, down from 159.911 seconds. Both settings used the same ELF and public journal. The overlap helped total throughput even though each individual prover slowed down under contention. The fastest pair’s join consumed 19,336 user cycles and 2.196 seconds including verification. Most time went to the leaf proofs.

Each measurement represents one run. Sequential time sums the component processes and rechecks. Concurrent time includes both workers and the merge, measured by a single wall clock. The clock excludes toolchain setup and moving previously archived inputs into place. For comparison, the [v11 H100](../v11/h100.json) pair took 383.591 seconds including rechecks. That is a 2.19× cross-system difference. Hardware, guest, segment limits and concurrency changed. The 1,000× goal against that reference would require the entire pair in 0.384 seconds.

## Coverage and limits

The 20 independently verified receipts cover **eight distinct heights** across overlapping experiments. They include a two-level recursive tree for 1–4, a batch across the validator change at 79,124–79,125 including 16 handover endorsements, and the final pair. The total of 951,808,442 guest user cycles includes repeats. [Baseline cycles](receipts/jobs.jsonl) and the three timing files above give per-job counts. Each of the 20 receipts is 223,514 bytes. The sum of their file sizes has no meaning as a historical root.

**A proof covering all 100,000 blocks under 5 MB remains outstanding.** The planned 16,384 batches and 16,383 joins have not been proven. No receipt passed the full-history check. Historical Category 5 signature checks were retained wherever the chain required them. The first three heights use legacy signatures only. The RISC Zero proof itself has no demonstrated Category 5 soundness. The proof checks historical certificates and linkage, not full execution of all transactions.

## Reproduction and cost

Use [the build and verification guide](README.md) and [host configuration](wide.sh). The final experiment used parallel.py with the larger-segment executable and a fresh wideparallel output directory. The public client checks that receipt against the same expected journal as the sequential root.

```sh
cargo run --release --locked --manifest-path check/Cargo.toml -- receipts 99999 100000 wideparallel
```

The CUDA runtime used one Secure Cloud B300 SXM6 AC, 16 assigned vCPUs and 188 GB host RAM in EUR-IS-1, using the official RunPod image runpod/pytorch:3.1.0-cu1320-torch2150-ubuntu2404. The CUDA kernels used the native architecture. The five generated Keccak source files were split at function boundaries with exact reconstruction checks. GPU memory peaked at 89,808 MiB in 2,087 device-wide samples. Sampling intervals were about one second during active runs, with gaps between experiments.

The pod ran from 14:44:15 to approximately 15:39:29 UTC on 16 December 2026, including build retries. Estimated rental cost is $8.56 at $9.29 per hour plus temporary disk. The itemized charge was pending after deletion. The original 100 GB archive remains at $9/month.

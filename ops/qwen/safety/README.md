# Qwen execution safety checks

The [mainnet deployment](../execution/) uses the portable kernel after cross-platform replay. The comparison below explains why the original backend was excluded.

The [first trial](../consensus/) pinned a GGUF and used the llama.cpp b13171 CPU server. We replayed the five confirmation prompts on an ARM64 Mac and on Contabo AMD64 using [the same release](https://github.com/ggml-org/llama.cpp/releases/tag/b13171). The two builds disagree. This profile must stay off mainnet.

[replay.py](replay.py) splits the 638 recorded tokens into 36 slices of up to 20. Each starts from the exact recorded prefix. Contabo matched 36/36, Apple Silicon matched 22/36. The first differences for the five prompts were at zero-based offsets 128, 71, 14, 6 and 40 respectively. See [Apple Silicon](evidence/mac.jsonl) and [Contabo](evidence/amd.jsonl). The model SHA-256 is b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897. The macOS ARM64 archive SHA-256 is 2aabc6be47f7287c30c734c6af2118a765b8e1db17bde84af3a34c134561d84b and Ubuntu x64 archive SHA-256 is 9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b. Use only the public test prompts in an isolated environment.

## Portable execution experiment

The [Rust kernel](../../../crates/state/src/portable/kernel.rs) reads the fixed GGUF layout, unpacks Q4_K and Q6_K, and uses signed 8-bit activations with 32-bit integer dot products. AVX2 and scalar execution use the same scaling and reduction order. Normalization, rotary position updates and attention use ordered single-precision operations with fixed coefficients. This is a different numeric profile. The output can differ from llama.cpp. See the original [quantization format](https://github.com/ggml-org/llama.cpp/blob/b13171/ggml/src/ggml-quants.c).

Six prompts, 20 output IDs each, matched across [ARM64](evidence/arm-kernel.jsonl) and [four concurrent AMD64 runs](evidence/amd-kernel.jsonl). The four timings for a prompt are in completion order. The longest decode was 2.110 seconds. These timings exclude prompt processing, model loading, voting and persistence. The microbenchmark threads share immutable weights and have independent attention caches. This is a bounded comparison, with no guarantee of determinism across every input, CPU and compiler.

From the repository root with the pinned model available locally, verify the layout before using the stand-alone benchmark. The kernel is specific to this image. Never supply arbitrary model files.

~~~sh
python3 ops/qwen/safety/portable/layout.py "$MODEL" | diff - crates/state/src/portable/layout.rs
rustc --edition 2021 -O -Ctarget-cpu=native crates/state/src/portable/kernel.rs -o /tmp/arq-qwen-bench
/tmp/arq-qwen-bench "$MODEL" 1 < ops/qwen/safety/portable/inputs.txt
~~~

The optional qwen-portable-trial feature has a distinct step tag and runtime commitment. It limits transitions to 20 generated IDs. A mixed state binds the EVM root before the Qwen state, so both affect the signed outcome and snapshot integrity checks. The existing mainnet ID remains excluded.

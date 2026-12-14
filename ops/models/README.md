# Gemma and Phi execution measurements

The three mainnet hosts each ran four isolated workers with the pinned images in
[manifest.json](manifest.json) and the runtime and decoding settings in
[replay_cost.py](replay_cost.py). The workers received the same token prefix.
[production.json](production.json) records one output per case after checking
all twelve outputs for exact equality. Each time is the wall time for four
parallel calls on that host, excluding process startup. The question was
“Explain why the sky is blue.” The longer replay prefixes repeat its template.

| Model | Slowest replay, 199 input tokens and 1 output | Slowest 20-token step |
| --- | ---: | ---: |
| Gemma | 12.8261 s | 8.0254 s |
| Phi | 11.8842 s | 6.9017 s |

All twelve workers agreed on each of ten cases per model. This is a small
determinism and timing sample. No model votes, consensus execution or archive
uploads were produced by the benchmark. A scheduled five-second block cannot
wait for this work. The consensus feature remains disabled while the prepared
result path, checkpoint replay, archive publication and recovery are incomplete.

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
wait for this work. Gemma and Phi answer on the ARQ execution layer.

## Public chat measurements

See the [speed ranking](chat-latency.json) and [simultaneous chat tests](chat-capacity.md)
for public ARQ execution layer timings, model limits and receipt verification.

## Mainnet weight archive

Archive publication started with [Gemma at 80580](https://explorer.arq.fyi/#block/80580)
and [Phi at 80582](https://explorer.arq.fyi/#block/80582).
[Live progress](https://explorer.arq.fyi/models/) counts indexed parts.
Each signed block can include one part of up to 1 MiB alongside the existing
payments. Receipts and inference work take priority. No inference or new
sponsor transaction is needed to archive a part.

A complete mirror has 2,375 parts for Gemma (2,489,894,016 bytes) and
2,377 for Phi (2,491,874,272 bytes). Check each against the image digest
in [manifest.json](manifest.json). The final hash requires all parts.

On a mirror with the public view, trusted validator roster, public indexer
and Qwen restore verifier installed, run from this directory

```sh
python3 -B restore_archive.py gemma
python3 -B restore_archive.py phi
```

The reader checks each certificate and body, the pinned model and part
proof, the index and increasing heights, then the concatenated SHA-256.
Pass `--output /path/to/new.gguf` to keep the verified bytes. An incomplete
archive fails the check. See [Studio](../qwen/studio/) for the separate
execution images and receipt format.

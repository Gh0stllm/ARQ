# ARQ and GH0ST Qwen adapter · experimental candidate 2

**Staging only.** The model can give incorrect answers about network settings, assets and bridge direction. Do not use generated text for payment instructions. This checkpoint does not activate or change any public service.

[Download the adapter](arq-gh0st-v2.safetensors) · [Training record and hashes](manifest.json) · [Reproduction](../)

This is a modified version of [Qwen3-1.7B](https://huggingface.co/Qwen/Qwen3-1.7B), adapted on 320 manually prepared examples. The artifact contains the 96 learned low-rank matrices and the scale. Use [merge.py](../merge.py) with the exact original ARQ archive. The tensor names, scale and orientation are specific to this experiment. Keep the [Apache 2.0 license](LICENSE) when redistributing. The base model is separate.

The published adapter SHA-256 is `e383b034620261a09bc070a1cc0e42f4b9c4432ac49603b7aecada8500d60158`. The staged merged image SHA-256 is `b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea`. Floating-point and quantization differences can change an independently rebuilt digest. Use the expected digest to check exact identity.

# Local question answering for ARQ

[Qwen3 1.7B](https://huggingface.co/Qwen/Qwen3-1.7B) can answer a question and use prior turns to handle follow-ups. This standalone trial uses the non-thinking chat format, greedy decoding, a 2,048-token context and up to 256 output tokens per reply. It stops on the model's end-of-turn marker. The program keeps up to six recent exchanges in memory and discards the oldest pairs when space runs low.

## Run on a development machine

The trial used Python 3.12 and llama-cpp-python 0.3.36. Use the file `Qwen3-1.7B-Q4_K_M.gguf` from [Unsloth's quantization](https://huggingface.co/unsloth/Qwen3-1.7B-GGUF). The script checks the local file against the tested SHA-256 digest before loading. It never fetches weights or contacts a chain.

```sh
python3 -m pip install 'llama-cpp-python==0.3.36'
python3 scripts/ask_qwen.py /path/to/Qwen3-1.7B-Q4_K_M.gguf
```

Use `/new` to clear the conversation or `/quit` to exit. You can also pass one quoted question after the model path. Avoid sensitive information. Shell history and terminal scrollback may retain text.

## What the trial showed

Four local quantizations received the same eight questions on a Mac. The 0.6B Qwen3 model answered Sydney for Australia's capital. Qwen3 1.7B, Qwen3.5 2B and Qwen3 4B Instruct answered Canberra. None of the four gave the correct ARQ EVM gas currency without context. The unassisted 1.7B answer was ETH.

The launcher supplies a short snapshot from [ARQ EVM settings](../evm/MAINNET.md) and [staging notes](../ops/ai/README.md) when the conversation mentions ARQ, GH0ST or GPT-2. Qwen3 1.7B then answered wGH0ST and correctly handled a follow-up about the chain ID. The [sample responses](qwen-chat-samples.jsonl) contain eight independent prompts plus that follow-up, recorded in order with the launcher logic. These are spot checks. The model can still give wrong answers and the notes can go stale.

## Chain boundary

This trial uses local inference and consumes no sponsor fees. The public GPT-2 validators pin a different model digest, tokenizer, checkpoint layout and deterministic integer implementation. Deploying Qwen on that network would require a separate versioned execution path, model verification, prompt processing across blocks, end-of-turn accounting and identical replay across validators. Local output speed does not measure validator throughput.

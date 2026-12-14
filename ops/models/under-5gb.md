# ARQ execution layer · Small model shortlist

15 December 2026. These are research candidates for text chat. No new models
were installed for this comparison. Each main GGUF is under 5,000,000,000
bytes. The sizes exclude the runtime, context cache and any vision or audio
projector. The hash and length are publisher metadata. Recheck both after a
download and review the model's terms before any public service.

I would compare Huihui Qwen3.5 4B with the original Qwen3.5 4B first.
They fit the same Q5_K_M precision and differ by just 35 MB. Check whether
fewer refusals come at the cost of accuracy. Use the same questions about
ARQ, general knowledge, code and Malayalam. Measure time to first token,
reply speed, peak RAM and concurrent payment block timings. The installed
runtime contains the Qwen 3, Qwen 3.5, Gemma 4 and LFM2 architectures.
Loading and performance on ARQ are untested.

| Candidate and exact file | Precision | GB | Why test it |
| --- | --- | ---: | --- |
| [Huihui Qwen3.5 4B](https://huggingface.co/mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF/blob/9d3aebb998fcf084086a3d1c60c31035fcfbf8e1/Huihui-Qwen3.5-4B-abliterated.Q5_K_M.gguf) | Q5_K_M | 3.11 | First choice for less-filtered general chat |
| [Qwen3.5 4B](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/blob/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q5_K_M.gguf) | Q5_K_M | 3.14 | Baseline for accuracy and coding |
| [DeepSeek R1-0528 Qwen3 8B Heretic](https://huggingface.co/mradermacher/DeepSeek-R1-0528-Qwen3-8B-heretic-GGUF/blob/4d6713d86beb7c6b4173a8b50ea47ec01921a49b/DeepSeek-R1-0528-Qwen3-8B-heretic.Q4_K_S.gguf) | Q4_K_S | 4.80 | Less-filtered reasoning model derived from R1, separate from V4.1 |
| [Gemma 4 E2B community variant](https://huggingface.co/TrevorJS/gemma-4-E2B-it-uncensored-GGUF/blob/4345c0c77cde7da43084c94b1deac23c09bccfc1/gemma-4-E2B-it-uncensored-Q4_K_M.gguf) | Q4_K_M | 3.43 | A smaller alternative with fewer filters |
| [Huihui Qwen3.5 9B](https://huggingface.co/mradermacher/Huihui-Qwen3.5-9B-abliterated-GGUF/blob/419ca34f424adbd9276c09e0271cb6b718e8da1d/Huihui-Qwen3.5-9B-abliterated.Q3_K_M.gguf) | Q3_K_M | 4.62 | Larger model at lower precision. Check quality loss |
| [Gemma 4 E4B IT](https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF/blob/bfc15c382204943c3a8fff0c750b94ae2364d7a3/gemma-4-E4B-it-Q4_K_S.gguf) | Q4_K_S | 4.84 | Try against our Gemma 3 model |
| [Liquid LFM2.5 1.2B Instruct](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/blob/8ed288026e23958ad9dfa92d53ed773a8eee7125/LFM2.5-1.2B-Instruct-Q8_0.gguf) | Q8_0 | 1.25 | Lightweight option for short responses |

## Models trained on example answers

These are Qwen community releases. Teacher names refer to the publisher's
description of the training data. They do not identify the inference model or
imply equivalent performance. The Heretic builds target fewer refusals. Review
the license and provenance of each build and its underlying dataset before
serving it. No behavioral testing has been performed for this list.

| Publisher's teacher description and selected file | Actual model | Precision | GB |
| --- | --- | --- | ---: |
| [GPT-5.2 High](https://huggingface.co/TeichAI/Qwen3-4B-Thinking-2507-GPT-5.2-High-Reasoning-Distill-GGUF/blob/053e7f77142aeea5460d8aed2042ba04cca2bd79/Qwen3-4B-Thinking-2507-GPT-5.2-High-Reasoning-Distill.q4_k_m.gguf) | Qwen3 4B Thinking | Q4_K_M | 2.50 |
| [gpt-oss-120B](https://huggingface.co/Jackrong/gpt-oss-120b-Distill-Qwen3-1.7B-Thinking-GGUF/blob/c1dd6d552f3394ae87d9a3685540d7939bf52f33/qwen3-1.7b.Q4_K_M.gguf) | Qwen3 1.7B | Q4_K_M | 1.11 |
| [Claude 4.6 Opus](https://huggingface.co/mradermacher/Qwen3.5-4B-Claude-4.6-Opus-Reasoning-Distilled-v2-heretic-GGUF/blob/af39c6e127813da0e20fe84c8031833e674ed0f0/Qwen3.5-4B-Claude-4.6-Opus-Reasoning-Distilled-v2-heretic.Q5_K_M.gguf) | Qwen3.5 4B Heretic v2 | Q5_K_M | 3.07 |
| [Claude 4.6 Opus](https://huggingface.co/Jackrong/Qwen3.5-4B-Claude-4.6-Opus-Reasoning-Distilled-GGUF/blob/cd70250b528abda79bc0390af5031c40e0a73edc/Qwen3.5-4B.Q5_K_M.gguf) | Qwen3.5 4B | Q5_K_M | 3.11 |
| [Kimi 2.5](https://huggingface.co/khazarai/Qwen3-4B-Kimi2.5-Reasoning-Distilled-GGUF/blob/d85db8ebe7b14a82c3d50fcff0c28841d883ee63/qwen3-4b-thinking-2507.Q6_K.gguf) | Qwen3 4B Thinking | Q6_K | 3.31 |
| [Kimi K3](https://huggingface.co/somenetworktrouble/Qwen3.5-9B-Kimi-k3-Distilled-heretic-GGUF/blob/3c68d10b8efb201f6a1cbcc5778a9d5792a75363/Qwen3.5-9B-Kimi-k3-Distilled.Q3_K_S-heretic-26-0278870-Q3_K_S-64.gguf) | Qwen3.5 9B Heretic | Q3_K_S | 4.36 |

## Publisher SHA-256 digests

```text
a93fe75df87619da6f28bef8faf895799a8bbda238c29bc0dbb40ae418054ad4  Huihui-Qwen3.5-4B-abliterated.Q5_K_M.gguf
8814232b85594dcd46c50e5b8b29324a7efe9e746edbe8a3d1df3d3fce7aad39  Qwen3.5-4B-Q5_K_M.gguf
db1af820a5afbe386d6e3bf6f3884d7e6cb4ac24911b49494dd8fbb3e2b0ffb4  DeepSeek-R1-0528-Qwen3-8B-heretic.Q4_K_S.gguf
1d962b902bfaca94fb60b74736798717861f38457dea092075bc1ba49e1baa0e  gemma-4-E2B-it-uncensored-Q4_K_M.gguf
5a9dd2c815674a38ee8f1d8c5beddda609dd6ae8a3142e451de45333a074cfd0  Huihui-Qwen3.5-9B-abliterated.Q3_K_M.gguf
0fdbd6df44e505481a0636fe3160d230d6de2ecf0f8a20f06a5c64adef0cae00  gemma-4-E4B-it-Q4_K_S.gguf
f6b981dcb86917fa463f78a362320bd5e2dc45445df147287eedb85e5a30d26a  LFM2.5-1.2B-Instruct-Q8_0.gguf
bf84f588f417e30af53cdb4115675464fa23cc78878f14d891f9178174beb2d0  Qwen3-4B-Thinking-2507-GPT-5.2-High-Reasoning-Distill.q4_k_m.gguf
0a1a78fdd89721f334ea3379caa1494b0d51863801a7f648e79bf0ec484a4158  qwen3-1.7b.Q4_K_M.gguf
c23aae854459ad3a345c03b7e9b2b62fa3be1ddf8a424ae76b93c93517da09bc  Qwen3.5-4B-Claude-4.6-Opus-Reasoning-Distilled-v2-heretic.Q5_K_M.gguf
55863d344ed1e03e6d78f6782340a9de9d6a3c23af5ea0b881743776acc35a68  Qwen3.5-4B.Q5_K_M.gguf
63627f8180991a42d8673c57fe05e61850eaf5f1c976e00b6f3515ae07d2d7b6  qwen3-4b-thinking-2507.Q6_K.gguf
e96cccf8508ca709b5ffe121b010ba72fc0c184dd562aa6e14c06af72f439553  Qwen3.5-9B-Kimi-k3-Distilled.Q3_K_S-heretic-26-0278870-Q3_K_S-64.gguf
```

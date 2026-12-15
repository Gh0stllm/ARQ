# ARQ AI hub

[ai.arq.fyi](https://ai.arq.fyi/) serves the existing web clients at /phi/, /gemma/, /glm-open/, /glm/, /huihui/, /dolphin/, /qwen/, /gpt/, /kimi/, /opus/ and /gpt2/. The original domains remain available. The hub has its own browser origin. No existing history is copied. Regular chat storage on the new origin is separated by model-specific keys and shares a browser security boundary. Public Qwen is at /qwen/public.html. GPT-2 story generation stays on the staging chain and the link to mainnet points to confirmed replays.

The directory order follows the short-answer benchmark. The three Distill interfaces use community Qwen variants. The Uncensored tags refer to the published descriptions of [Huihui GLM](https://huggingface.co/huihui-ai/Huihui-GLM-4.7-Flash-abliterated), [Huihui Qwen](https://huggingface.co/huihui-ai/Huihui-Qwen3-4B-Instruct-2507-abliterated), [Dolphin](https://huggingface.co/dphn/dolphin-2.9.3-mistral-7B-32k) and [Opus Distill Heretic](https://huggingface.co/mradermacher/Qwen3.5-4B-Claude-4.6-Opus-Reasoning-Distilled-v2-heretic-GGUF). Outputs can still include refusals.

## Release

Run the build on a gateway with the Qwen, GPT-2 and Studio public sites installed. Copy index.html, hub.css, hub.js, build.py and config.py into a fresh build directory. Include directory.js and signatures.js from sites/explorer/models. From the repository root, bundle sites/sealed/private.js into the same directory with ops/rabby/node_modules/.bin/esbuild using --bundle --platform=browser --target=es2022 --format=esm --minify and --outfile pointing to private.js.

Run build.py with a new destination directory. It copies only public assets. Publish the output at /opt/arq-hub/live and use the output of config.py as the dedicated ai.arq.fyi Nginx site after provisioning the certificate. The generator reads the existing Studio upstream addresses at deployment. It reuses the original connection limits and pinned worker certificates. Check Nginx configuration before reload. Retain the previous site and configuration for rollback. Rebuild when the original clients or worker addresses change.

## Receipt display

The Explorer uses its existing block stream. It checks the roster, hashes the activity fields and recomputes the block receipt root. It does not independently authenticate every block signature or verify model execution. A prompt marker and reply commitment are independent events. A reply can be missing or land in a later block. The display never matches unrelated events into conversations. Private chats publish no markers. GPT-2 staging traffic stays separate from mainnet.

The panel starts with the Explorer block window and retains up to 16 entries over at most 100 blocks. With Playwright and Chromium installed, run `node ops/models/test_receipt_ui.cjs` from the repository root. This test generates local synthetic receipt batches and intercepts network requests.

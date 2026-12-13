# ARQ Explorer

[Live explorer](https://explorer.arq.fyi/) · [GPT-2 run](https://explorer.arq.fyi/#ai/runs/61486) · [Qwen receipt](https://explorer.arq.fyi/qwen/#receipt/9dbdbd86562f3a23338fc27ff73abd1cfd3bed7d3b29293a926713ffad77ddfd)

The dashboard reads the latest 25 records plus one parent for timing. It follows the public RPC while the tab is visible. An unchanged height for 2.5 target intervals switches the live indicator to Delayed. The block gallery lets you preview the block types without signing or submitting transactions. The motion switch and reduced motion setting stop the particle display.

The current block controls the scene and validator lights. A pending AI signal is used only for the immediately following height. Validator lights reflect the recorded seats on a confirmed block. Download its certificate to check the signatures independently. The [Qwen verifier](qwen/) checks receipt inclusion in the browser.

[Qwen runs](https://explorer.arq.fyi/qwen/runs.html) reads the public execution index. Search for a signed request ID to follow the six on-chain steps. A model block links to its archive part. For the default chat, use the separate receipt checker. The run page displays RPC records and links to the signed blocks. It does not run the model or cryptographically validate the records in the browser.

## Assets and checks

Serve this directory as a static site with the routes in `_redirects`. For a clean checkout, copy the icon, Space Grotesk, IBM Plex Mono and their license files from `../qwen/assets/` into `assets/`. GPT-2 replay needs the pinned tokenizer JSON and first recorded run. Run `python3 sites/explorer/ai/prepare.py /path/to/tokenizer.json` from the repository root. Replay decodes token IDs only. New completions run on [the staging validators](https://gpt2.arq.fyi/). Rebuild the Qwen verifier with lookup enabled as described in its README.

The replay check requires Node, Playwright Core and Chrome. Run `node ops/public/test_explorer_motion.cjs` from the repository root with Playwright Core installed. Set `ARQ_EXPLORER` to a draft origin for preview testing. The test reads public historical blocks, simulates pending and confirmed responses inside Chrome and checks for moving frames and the four seat indicators. It never posts to the chain.

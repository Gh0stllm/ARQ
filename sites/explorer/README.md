# ARQ Explorer

[Live explorer](https://explorer.arq.fyi/) · [GPT-2 run](https://explorer.arq.fyi/#ai/runs/61486) · [Qwen receipt](https://explorer.arq.fyi/qwen/#receipt/9dbdbd86562f3a23338fc27ff73abd1cfd3bed7d3b29293a926713ffad77ddfd)

The dashboard reads the latest 25 records plus one parent for timing. It follows the public RPC while the tab is visible. An unchanged height for 2.5 target intervals switches the live indicator to Delayed. The block gallery lets you preview all 18 activity types without signing or submitting transactions. The motion switch and reduced motion setting stop the particle display.

The current block controls the scene and validator lights. A pending AI signal is used only for the immediately following height. Validator lights reflect the recorded seats on a confirmed block. Download its certificate to check the signatures independently. The [Qwen verifier](qwen/) checks receipt inclusion in the browser.

## Assets and checks

Serve this directory as a static site with the routes in `_redirects`. For a clean checkout, copy the icon, Space Grotesk, IBM Plex Mono and their license files from `../qwen/assets/` into `assets/`. The GPT-2 studio also requires its [browser build](../gpt2-browser/), archive and tokenizer. Rebuild the Qwen verifier with lookup enabled as described in its README.

The replay check requires Node, Playwright Core and Chrome. Run `node ops/public/test_explorer_motion.cjs` from the repository root with Playwright Core installed. Set `ARQ_EXPLORER` to a draft origin for preview testing. The test reads public historical blocks, simulates pending and confirmed responses inside Chrome and checks for moving frames and the four seat indicators. It never posts to the chain.

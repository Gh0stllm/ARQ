# GPT-2 on ARQ staging

[Open the staging site](https://gpt2.arq.fyi/). This is text completion with a test sponsor. The browser downloads the tokenizer and renders the continuation. Four validators on a separate chain generate it.

For the static root copy these files, preserving the assets subdirectory.

- index.html and app.js from this directory
- chat.css, activity.css, public.css, studio.js, ghost.js, activity.js and assets/ from [Qwen](../qwen/)
- tokenizer.js and tokenizer.json from [the explorer](../explorer/ai/)

Use the [staging portal](../../ops/ai/portal.py) for profile, run and resume. The hosted page checks the H2 chain ID and 100-token chunk size. The loopback console permits disposable chain IDs. A pending run is held in session storage, including its opening token IDs. Reloading queries the existing ID. A duplicate block must match the earlier height, root and token IDs. The client checks receipt fields and reported vote counts. It does not independently verify validator signatures.

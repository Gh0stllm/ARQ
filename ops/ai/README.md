# GPT-2 on ARQ staging

[Open the studio](https://gpt2.arq.fyi/) · [Service status](https://gpt2.arq.fyi/profile) · [Validator benchmarks](../../docs/contabo-ai-2026-12-13.md)

Prompts and generated token IDs enter a public test ledger. Use non-sensitive text. The browser loads the tokenizer and renders confirmed output. The four Category 5 test validators compute GPT-2 Small INT8 on a single host, so a host outage affects all four. This network has its own chain ID, keys and sponsor. Mainnet and real balances are outside this trial.

## Text completion

The [live studio](https://gpt2.arq.fyi/) uses the H2 opening for new requests. The [explorer](https://explorer.arq.fyi/#ai/runs) only replays historical mainnet output. The two ledgers are independent. Both pages use the pinned tokenizer for text conversion. Neither downloads weights or executes GPT-2 in JavaScript or WebAssembly.

H1 always takes the highest score and can fall into a loop. H2 blocks repeated token triples, penalizes recent tokens and takes an integer-weighted draw from the top 32 eligible tokens. Each draw derives from the signed request and the cumulative score digest. Replaying a signed request produces the same result. Separate requests can produce different completions. The output may still have repeated ideas or incorrect facts.

The prompt length marker preserves H1 snapshots. The outer step tag stays H1, with the H2 selection signed inside the opening call. Before upgrading an existing trial, build in a separate copy of the workspace with the same public Category 5 roster, chain, roster digest and activation anchor used by that fixture. A stock build cannot vote for that network. Compare all four snapshots and preview a valid candidate against the pinned build before switching the service. Keep private keys on the host.

Six public test runs at staging heights 26–32 generated 660 tokens. One request spanned two blocks. Each block carried four dual votes. All six outputs had zero repeated three-token sequences. On the previous build, the same first three prompts repeated 75, 66 and 75 triples respectively across 100 generated tokens each.

## How many requests fit?

One prompt runs at a time. Nine more can wait in arrival order. The next submission receives HTTP 429. These limits apply to requests, not unique users or page views. The studio makes a block on demand and starts subsequent blocks about five seconds apart. A block delivers up to 100 output tokens together. Under steady load that allows roughly 12 one-block replies per minute, or six 200-token replies per minute while funded.

In the [11-client test](queue-test.jsonl) on 13 December 2026, all clients requested 100 tokens for the four-token prompt “Once upon a time”. The test used the public HTTPS hostname with the new server address pinned during DNS propagation. TLS verification stayed enabled.

| Result | Measurement |
| --- | --- |
| Accepted / full | 10 / 1 |
| First / fifth / tenth completion | 4.36 / 24.45 / 49.67 seconds |
| Blocks | 5–14, four dual votes each |
| Combined output | 1,000 tokens in 49.67 seconds |
| Test sponsor fees | 10 × 0.01134 ARQ |

Each cumulative score digest agreed with the independent integer reference for that job. The log reports client timings, queue positions, state roots and job digests. It is a short burst test, with no measurement of the maximum number of passive viewers.

After an idle service restart at height 14, a regular Chrome session used public DNS and requested 200 tokens. Reloading after block 15 recovered the stream. Block 16 completed the job in 9.54 seconds from submission, including the reload. Both output slices and score digests agreed with the reference. The database showed 11 confirmed reservations totalling 0.13574 test ARQ, including a single 0.02234 ARQ reservation for the two-block request. All four ledgers agreed at height 16.

## Sponsorship and recovery

- The separate sponsor pays up to 100 test ARQ in a rolling 24-hour window. A four-token input and 100-token output cost 0.01134 test ARQ, or at most 8,818 such jobs per window assuming sufficient balance and no other jobs. There is no automatic top-up.
- The browser stores a pending request in tab session storage. A reload asks for the same request via `/resume`. The portal keeps the most recent 128 requests in memory. Reload recovery depends on that history and the same tab.
- A service restart clears the queue and in-memory responses. The ledgers and SQLite reservations persist. Startup checks all four tips and can continue a fully committed intermediate job. Inconsistent tips or a partial next round require inspection. Unconfirmed reservations keep counting against the budget. Never re-sign an uncertain request to recover its response.

## Operator notes

Build a **fresh** fixture with `scripts/build-ai-trial.py` using `--fast --console` as described in the benchmark notes. Keep the archive and its private test keys off the web root and out of version control. Never run competing copies. The loopback preview uses a separate fixture and expires after an hour.

The service runs the extracted fixture in a private directory under `/var/lib/arq-ai-stage`. The model must be readable at the path used by `scripts/ai-contabo.py`. Install `portal.py` and `scripts/ai_budget.py` in `/opt/arq-ai-stage`. The systemd unit uses a dedicated account, a Unix socket, no IP networking, a 3 GiB memory limit and a seven-core CPU quota. The portal refuses new work below 100 GiB free.

Only the two studio files from `sites/ai-trial` and their static dependencies from `sites/explorer` belong in the web root. These include the pinned tokenizer, tokenizer and field modules, stylesheets, font, icon and licenses. The nginx fragments assume a certificate for the studio hostname. Keep the socket group accessible to nginx, keep the fixture private and validate nginx before reloading. Check `/profile` for online status, queue occupancy and height.

# ARQ mainnet RPC

Use https://rpc.arq.fyi for ARQ EVM. POST accepts JSON-RPC. GET serves the network details and a height check. OPTIONS handles browser preflight. [The previous URL](https://arq.fyi/rpc) stays active for existing clients.

The dedicated host serves requests directly through Nginx. Install rpc-http.conf for webroot certificate validation, then enable rpc-tls.conf with the existing arq_read rate limit zone and an automatically renewing certificate. Render index.html with `node ops/public/domain/render.mjs` and put it beside rpc.js, rpc.css and the homepage assets in `/opt/arq-rpc-domain/site`. The root accepts direct POST requests with no path or redirect. Only the JSON-RPC handler receives wallet requests.

The Netlify function proxies the raw POST body to a fixed TLS endpoint. It strips credentials, disables caching and never retries a submission. If a write times out, look up the signed transaction hash before sending again.

Run `node --test ops/public/domain/test.mjs` from the repository root. Copy rpc.css and rpc.js to the ARQ homepage publish directory. Deploy the existing homepage with `--functions /absolute/path/to/ops/public/domain/functions` on every release to retain the route. The page reuses the ARQ homepage logo and fonts. Check a preview with GET, OPTIONS and a batch containing eth_chainId and eth_blockNumber. Compare eth_getBlockByNumber at the same height with the origin before publishing.

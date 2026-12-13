# ARQ home

The production site is [arq.fyi](https://arq.fyi/). Copy the icon, fonts and license files from [the shared assets](../qwen/assets/) to the assets directory before serving. Use the included Netlify routing and header rules. The responsive ecosystem grid links to the canonical deployment for each app.

## Deployment checks

Deploy the home page with the RPC function from `ops/public/domain/functions`. A static-only upload drops the legacy `/rpc` handler. Use the existing project with a draft first. From the repository root, run the following with the Netlify CLI available.

~~~sh
netlify deploy --dir sites/home --functions ops/public/domain/functions --site arq-protocol --no-build
~~~

Set `ARQ_HOME` to the preview origin and run `node ops/public/test_domain_routes.mjs` before publishing. Repeat without the environment override on production. The test checks both legacy paths, the dedicated domain, the explorer proxy and the home page feed using read-only requests.

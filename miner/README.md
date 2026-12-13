# ARQ Miner · Trial 01

[Open the browser trial](https://mine.arq.fyi/) or [download the desktop kit](https://mine.arq.fyi/arq-miner.zip). Compare the ZIP against the [SHA-256 checksum](https://mine.arq.fyi/sha256.txt). See [START HERE](package/START%20HERE.txt) for wallet backup and launcher instructions.

**Payouts are off.** Trial work has no monetary value, provides no future entitlement and does not produce ARQ blocks. Run only on devices you have permission to use. One CPU worker starts on explicit confirmation. Choose Quiet for a lighter load. Switching tabs pauses browser work.

## How it works

The web and terminal clients hash a trial challenge, a public address and a little-endian nonce with SHA3-256. A share needs 13 leading zero bits. The public page runs locally, accepts only a public address or practice mode and does not submit shares to a server. Practice creates a temporary identifier. No wallet is required.

The downloaded HTML and terminal kit can create an encrypted ARQ wallet using GH0ST Wallet code. Keep a separate offline copy of the encrypted file and store the password separately. Use disposable wallets for this trial. The pool has no use for a private key.

The optional pool listens on 127.0.0.1 port 7331, verifies each share and keeps an in-memory daily count. Jobs last up to one hour. The pool resets at UTC midnight or on restart. Its example uses 950 simulated wGH0ST plus 20% of 250 simulated wGH0ST in fees. The aggregate daily ceiling is 1,000 wGH0ST inclusive of fees. Estimates divide the budget by verified shares and round down to whole base units. No mainnet credentials, payments or fee routing are connected.

## Development

Run from this directory with Node.js 22 or later. Builds reuse the sibling GH0ST Wallet sources, its installed extension dependencies and the assets in arq-home. End users only need the ZIP and a browser, or Node.js for terminal use.

- Run `node build.cjs` to regenerate dist, including the launchers in package.
- With Playwright and Chromium available, set D to a private temporary output directory. Run `node test.cjs` for standalone HTML and `sh trial-test.sh` for pool, reward, browser and terminal checks. Run `expect test-terminal.exp` for interactive controls with a temporary home directory.
- Run `sh release.sh` to regenerate public, the only directory intended for static hosting. This regenerates the ZIP checksum. Keep the response headers in _headers.
- After publication, run `node test-live.cjs` with D set to compare the HTTPS page and ZIP with local files and exercise the public controls.

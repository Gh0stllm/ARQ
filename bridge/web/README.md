# GH0ST bridge

The public site at https://bridge.arq.fyi/ shows the status of the
12-validator bridge. The escrow is open. The status page ships no signing controls while the mainnet return is being verified.
Old route URLs redirect to the status page. Build into a new directory.

```sh
node build.cjs "$PWD/site"
node test/public-only.cjs
```

The successor transfer form is built separately. It supports standard EVM
accounts with matching addresses and the 12-seat escrow only. Never deploy
the transfer bundle until the return has a matching burn and payout receipt.
A same-origin browser lock serializes reviews. Resume tracking checks an
existing request without sending it again. Only a past deadline, an unchanged
nonce, an idle gateway and an absent burn allow an expired return to clear.
No signed payload is kept in browser storage.

```sh
node instant/build.cjs "$PWD/instant-site"
node test/instant-session.mjs
```

The following interactive tests cover the transfer interface for a later
release. The public page accepts only the bound successor epoch. A missing
release or stale generation must never select an older bridge.

Use Playwright with Chromium for checks. Run from the directory containing site/. Tests take an optional preview origin without a trailing slash. Use a disposable browser profile. The isolated extension test makes a temporary key, signs locally, and intercepts ARQ submissions. The mock test replaces the wallet provider. Replay checks historical public receipts. None of these measure fresh end-to-end delivery.

```sh
node test/qa.cjs
node test/replay.cjs
node test/mock.cjs
wallet="$WALLET_EXTENSION" node test/address.cjs
wallet="$WALLET_EXTENSION" node test/direct.cjs
```

## Payment and timing

Deposits hold GH0ST on Robinhood. The importer waits for ten successor blocks and checks the header against two RPC providers. A receipt proof binds the event to the resulting chain of headers. The anchor depends on both providers and can be affected by reorganization. Native credit follows ARQ consensus.

GH0ST Wallet 0.8.8 adds a connector restricted to the main bridge origin. The wallet derives the address locally and retains only the file handle in extension storage. Each withdrawal needs approval. It signs one burn envelope or a registration and burn together using ML-DSA-65. The bridge checks all fields, including the original Robinhood wallet, and rechecks account state before each submission. Other native wallets may implement window.arq.request using the methods and payloads defined in connect.js. EVM providers are used only on the Robinhood side. Category 5 applies to validator certificates. Never put signing keys or relayer credentials in the site directory.

The relayer submits one authorization with eight distinct bridge approvals.
Robinhood releases the amount from the bound escrow and consumes the burn ID.
The live escrow remains paused until a separate guardian action.

The UI times submission through receipt observation. Closing the tab does not pause on-chain execution. Reopen Activity to check an existing transfer before submitting anything new. If provider and wallet receipts disagree, reconcile the original hash before retrying.

## Production checks

Check /bridge/instant/inbound/status.json, /bridge/instant/credits/status.json and /bridge/instant/payouts/status.json for current timestamps in milliseconds. Compare the inbound height to the Robinhood head less ten blocks and the payout cursor to /v1/status. Confirm both the ARQ receipt and matching token event before reporting delivery. An empty POST with application/octet-stream to /v1/transactions should return HTTP 400 without invoking a signer.


## Robinhood recipient previews

The bridge calls `deposit(uint256,bytes32)` with selector `0xc9630cb0`. For this exact function the final 64 hexadecimal digits of the input are the complete ARQ account. An EVM wallet can incorrectly interpret only the leading 20 bytes as an Ethereum address and report an unknown recipient. That address cannot serve as an ARQ account. Do not add a truncated address to the address book. Compare the full field, token amount, chain and lockbox. If any field differs, cancel the request.

The bridge verifies the complete recipient before requesting a deposit and checks the escrow event and exact token movement before accepting the ARQ credit. When approval is already mined, it also simulates the deposit on Robinhood before signing. Batched wallets submit both actions atomically and can simulate them together. A bridge website cannot change a third-party wallet's address decoder.

## Animated bridge

The Bridge and What’s happening? tabs share the current transfer. Switching tabs leaves the wallet request and receipt polling in place. The explainer can follow the reported step or play six chapters per direction. Its four validator switches illustrate the three-vote rule locally. They never change validator state.

Run `node test/story.cjs` against the published site, or pass the preview origin as its first argument. The check covers both directions, form preservation, keyboard controls, the quorum example, reduced motion and responsive widths. No wallet is needed.

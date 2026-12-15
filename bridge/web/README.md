# GH0ST bridge

[The live bridge](https://bridge.arq.fyi/) uses the 12-seat escrow. It supports standard EVM accounts at matching addresses on Robinhood and ARQ. The GH0ST subdomain and previous route paths redirect to the canonical form.

Build the live form in a new directory from this folder.

```sh
node instant/build.cjs "$PWD/instant-site"
node test/instant-session.mjs
```

The transfer form requests exact approval before deposit. Returns use an ARQ EVM typed signature. The wallet debits the entered amount including 0.000142949 wGH0ST in fees. [Mainnet receipts and limits](../../ops/bridge/rollout-79125.json) record the first complete test.

A same-origin browser lock serializes reviews. Resume tracking checks an existing request without sending it again. Only a past deadline, an unchanged nonce, an idle gateway and an absent burn allow an expired return to clear. Signed return payloads are never saved in browser storage.

Check the inbound, credits and payouts status files under `/bridge/instant/` for freshness, the enrolled escrow and quorum. Check both chains and the recipient balance before marking a transfer complete. The browser checks receipt fields against the configured roster. Independent certificate verification is a separate step.

For maintenance only, update the status copy and build the static page with `node build.cjs "$PWD/status-site"`. The status page has no signing controls. Changing the website cannot pause a contract.

## Robinhood recipient previews

The bridge calls `deposit(uint256,bytes32)` with selector `0xc9630cb0`. For this exact function the final 64 hexadecimal digits of the input are the complete ARQ account. An EVM wallet can incorrectly interpret only the leading 20 bytes as an Ethereum address and report an unknown recipient. That address cannot serve as an ARQ account. Do not add a truncated address to the address book. Compare the full field, token amount, chain and lockbox. If any field differs, cancel the request.

The bridge verifies the complete recipient before requesting a deposit and checks the escrow event and exact token movement before accepting the ARQ credit. When approval is already mined, it also simulates the deposit on Robinhood before signing. A bridge website cannot change a third-party wallet's address decoder.

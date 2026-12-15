# GH0ST Wallet 0.9.2 beta

[Passkey wallet](https://wallet.arq.fyi/) · [Signed Android beta and Chrome ZIP](https://wallet.arq.fyi/download/) · [Checksums](releases/0.9.2/SHA256SUMS.txt) · [Install and recover](releases/0.9.2/INSTALL.md) · [Release checks](releases/0.9.2/SECURITY-REVIEW.md)

## Bridge

Use [GH0ST Bridge](https://bridge.arq.fyi/) with the same standard EVM account on Robinhood and ARQ EVM. Native passkeys authorize ARQ payments. They cannot sign EVM deposits or returns. The new escrow is `0x832702BA2A6f584Dd1fbB8C6659b766fb192A348`. Read the matching `instant_balance` only when `instant_escrow` matches. Never combine retired balances or send a direct payment to an escrow.

These sources cover the dashboard, the separate browser signer and the shared Chrome and Android ARQ screens. Import paths match this repository. This is a source snapshot for review. Packaging, the Android wrapper, fonts, signed binaries and local release tooling are distributed separately. Never deploy this directory as a single website. The dashboard uses wallet.arq.fyi and passkey approvals use signer.arq.fyi. Their storage and security policies are separate.

## Replay the release checks

From `evm/`, install the locked dependencies and run `node wallet/certificates.test.mjs <fixture-directory>`. Save both `receipt.json` and `certificate.bin` from `https://wallet.arq.fyi/v1/finality/<transaction>/` under the fixture names below, for example `burn.receipt.json` and `burn.certificate.bin`.

| Fixture | Block | ARQ transaction |
| --- | ---: | --- |
| credit | 90,978 | 460662ba0acf6d305dc97f5beed76ce1f7a34ea01f56683e1f65dba71252cef3 |
| batch | 91,000 | 2957bf13993d362d59829f68357750c9a192ac4d570f6662a0b667d124cb8647 |
| burn | 91,002 | be46763ef6d7e8b88ce5547a3910c790fdf1e4d55c69d48adb0482be40d931dc |

Set `ARQ_TEST_CERT` to the absolute path of `burn.certificate.bin` for the passkey browser test. Run `node test/web-vault.cjs --live` from this folder with Playwright and Chromium. It uses a fresh disposable browser context, a virtual authenticator and intercepted transaction requests.

# 0.9.2 beta release checks

These are maintainer checks. No independent audit is implied.

- Android public beta version code 32. Verified APK signature scheme v3 and signing certificate SHA-256 `aa029a8d83c09f6331971b889c7e0c02aaecf21fb6ba000753b6aa4d4d086f2b`. See SHA256SUMS.txt for the downloadable files.
- Chrome has no retired native bridge approval popup. All versions link to https://bridge.arq.fyi/. The active escrow is `0x832702BA2A6f584Dd1fbB8C6659b766fb192A348`.
- The wallet requires the pinned 12-validator roster from height 79,125, a minimum of eight distinct Category 5 approvals and the expected root. Tested real certificates for a credit at 90,978, a batched payment at 91,000 and a burn at 91,002. Invalid quorum, duplicate seats and altered signatures fail verification.
- Account balances and nonces depend on the RPC. Verifying the block root does not prove account inclusion. Certificates over 2 MiB require the full archive verifier. The Robinhood payout needs a separate receipt.
- Checked Chrome and Android backup compatibility, QR review and rejection cases, and disposable virtual passkey recovery. Android UI tests used packaged assets in Chromium. No physical-device installation, real user sign-in or new funded transfer was part of these release tests.

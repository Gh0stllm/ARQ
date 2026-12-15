# GH0ST Wallet 0.9.2 beta

1. Back up first. Verify the encrypted backup and compare the full recovered address. Keep the password or recovery code separately. Never send it to another person.
2. Download the [release and checksums](https://wallet.arq.fyi/download/). With both packages in the same folder, run `shasum -a 256 -c SHA256SUMS.txt` on macOS.
3. Android users can install over the 0.9.1 public beta. Stop if Android requires uninstalling it. Chrome users should replace the files in the same unpacked folder, then reload the extension at `chrome://extensions`. For a first install, unzip in a permanent directory and choose **Load unpacked** in developer mode.
4. The [web wallet](https://wallet.arq.fyi/) uses signer.arq.fyi for passkeys and recovery. Save the encrypted file and keep its recovery code offline separately.
5. Open [GH0ST Bridge](https://bridge.arq.fyi/) in a browser with a standard EVM wallet such as Rabby. Confirm the same address on Robinhood and ARQ EVM. Native ARQ accounts, smart contracts and protected accounts cannot use this route.
6. Check any pending transfer before retrying. An ARQ burn receipt alone does not confirm a Robinhood payout.

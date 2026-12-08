# GL3 deposit 403 migration claim

The public claim is at https://vmi3773799.contaboserver.net/claim/. One original depositing key can bind one ARQ destination to a total of 1,000 ARQ. The source bridge alias has no separate allocation. The service accepts an EIP-191 personal message signature and stores the first verified destination across reboots. The claim host holds the public proof. Treasury spending keys stay on the signing computer.

## Settle an accepted claim

1. Check `GET /claim/api`. Continue when the status is `accepted`. The public proof includes the EVM signature and selected ARQ recipient.
2. In this directory on the signing computer run `npm ci`, then `node prepare.mjs /path/to/arq-wallet /path/to/treasury.arqkey /new/path/payout.arqtx`. The tool independently reconstructs and verifies the depositor’s signature, checks the chain and treasury, and signs locally. If it reports **registration signed**, submit that signed registration to the native RPC as `application/octet-stream`, wait for the account to show registered and repeat this step with a fresh output path.
3. Copy only the signed transfer to the claim server. Place it in the claim state directory as `incoming.arqtx`, readable by the running service user. Run `runuser -u arq-claim -- /usr/bin/node /opt/arq-public/claim/settle.cjs /var/lib/arq-claim/incoming.arqtx`. Settlement records the exact signed envelope before broadcasting. After an interruption, rerun the same command. It only reports paid after finding the matching successful native transaction and quorum. Directly broadcasting a different payment outside this process bypasses its duplicate protection.
4. Verify the receipt link at the public claim page. Preserve the claim state directory in backups. If a saved envelope expires or fails execution, reconcile its transaction ID, sender nonce and receipts before any manual recovery.

## Verification and deployment

`node --test claim.test.mjs` checks signer rejection, amount and destination binding, competing claims, duplicate submission and restarts using throwaway keys. Build with `node build.mjs RELEASE_DIR` after `npm ci`. Stage the site files, desktop wallet ZIP as `site/gh0st-wallet.zip`, service unit, nginx location and install script alongside the two bundles. On the Contabo host run the staged install script with Node.js 18 or newer, systemd and the existing ARQ nginx site installed.

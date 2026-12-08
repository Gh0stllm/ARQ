# Mainnet Category 5 finality

Starting at height 4, validators exchange dual signatures before writing a commit. Each vote covers chain, enrolled roster, height, round, parent root, transaction hash, resulting root, gas, outcome and seat. Three distinct seats must agree. Install the matching validator binary and `30-cat5-default.conf` on all seats. Startup replays certified history from genesis. Public proofs for every new block are at `/v1/finality/<transaction ID>/` and include the signed envelope and individual votes. GH0ST Wallet 0.8.4 independently verifies the signatures and payment fields.

From height 5 the producer in `arq-idle.service` proposes canonical empty block bodies. They bind the chain, next height and parent root. The same two quorums authorize the commit and the same archive verification runs on restart. The scheduler targets five seconds between idle proposals, skips occupied slots, and pauses idle production below 10 GiB of free disk. Its state lives in the existing validator archives. Payment submissions share the admission lock.

## Archive storage on Contabo

Starting at height 155, the explorer reads the envelope and signatures directly from a public copy of the finalized archive and checks its SHA-256 disk checksum. The HTTP proof paths stay the same. Earlier heights retain their original explorer proof files.

After a block has a published successor, `arq-archive-storage` compares finalized files byte for byte. For matching certificates, seats 0 and 1 share one inode with the public archive. Seats 2 and 3 share a second inode. A distinct certificate keeps its original bytes. Each seat writes new commits independently, and restart runs the full Category 5 check against its own archive path. Both copies reside on the same disk. Back up validator state and signed history to a separate device for recovery from disk loss.

The measured empty-block footprint fell from 784 KiB to 324 KiB, including both archive copies, round files and the public index. At five seconds per block this projects to 5.34 GiB per day before logs, filesystem overhead and payment traffic.

## Historical block 3 checkpoint

Seats 0, 1 and 2 replayed their native commit archives through height 3 from genesis. Each used its own ML-DSA-87 and SLH-DSA-SHAKE-256s keys, enrolled in the same roster by all four genesis voting keys. The signed statement covers the mainnet chain, roster, height, transaction ID, state root, sender, recipient, amount and seat. Its domain designates a successful native transfer. The test used separate local systemd signer identities on the existing Contabo host.

The seat 3 collector authenticated each Unix socket peer, checked both signatures against the receipt it independently replayed and persisted each packet before acknowledging it. Seat 3's systemd startup check rereads that seat’s live archive and database, verifies the three persisted votes and then starts the original validator process. The gate uses the root-installed roster and checkpoint in `/opt/arq-cat5`. Losing those public files prevents this validator from starting. At height 3 the normal transaction consensus used ML-DSA-65.

GH0ST Wallet 0.8.3 for Chrome pins the genesis voting keys and this roster fingerprint. It checks the four original-key enrollments, verifies three distinct dual-signed statements and hashes the native envelope locally. It compares the certified sender, destination and amount with the envelope before displaying a verified payment.

The public proof directory is `/cat5/<transaction ID>/` on the ARQ explorer host. It contains `receipt.json`, `roster.json`, `payment.arqtx` and the individual votes. The local [verification record](../../docs/launch/category5/verification.json) records the before/after mainnet state and browser checks. The [wallet capture](../../docs/launch/category5/wallet.png) shows the result. This deployment is scoped to block 3 with a fixed roster and one receiving validator.

For this deployment, the preparation stage used `prepare.sh`, both systemd units, `proof.py`, the Linux `arq-cat5` binary and the current `arq-local-validator` binary installed privately as `inspect`. The three sender units were invoked individually, in order. The activation stage used `activate.py` and `checkpoint-start.conf` in `/opt/arq-cat5`. It checked the persisted votes, held the submission lock through the restart, recorded the result, then published the public artifacts. Use the existing verification record when inspecting a completed run.

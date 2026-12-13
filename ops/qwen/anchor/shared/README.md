# Sharing a payment block with Qwen

**Contabo staging · 13 December 2026.** This experiment gives payments priority. A proposer can include one ready receipt commitment alongside a nonempty batch. The commitment uses zero payment slots and has no account, nonce or gas charge. It adds 55 bytes to the proposal and each archived copy. A missing, malformed or oversized attachment leaves the original payments alone. A production publisher would need to retain deferred receipts for the next eligible block.

See the [ten-minute endurance run](endurance/) for 60 paired workloads and simultaneous mainnet observations.

## What validators sign

[Attachment selection](attach.py) wraps the unmodified payment bytes with a 14-byte format tag and the existing [41-byte Merkle commitment](../merkle.py). The three formats cover small native batches, large experimental native batches and the isolated EVM trial. [Framing checks](../../../../crates/state/src/batch_qwen.rs) reject nested attachments and preserve the original block byte limits. [Ledger execution](../../../../crates/state/src/batch.rs) validates the original signatures, nonce, gas and balances. The block digest hashes the entire proposal, including the commitment. The existing precommit quorum and Category 5 attestation both bind that digest. The state root alone cannot authenticate the attachment.

The AI certificate verifier checks the question, answer and eight signatures against each fixture roster. A Merkle branch links the certificate to the committed root. A Category 5 block certificate authenticates the bytes that were committed. Validators do not run Qwen or verify the AI certificate set during consensus. A client still needs the original signed receipt and inclusion path to authenticate a particular answer. An arbitrary well-formed root by itself makes no claim about answer quality or authenticity.

## Measurements

The [trial log](trial.jsonl) covers 28,014 native transfers and four EVM payments in 16 scheduled slots. Eight blocks included a commitment. The first combined three native transfers with the 28 [archived test receipts](../../) and their 224 verified signatures. Seven more blocks each committed 10,000 synthetic hashes. All 70,028 inclusion paths checked out. Only the 28 archived answers represent model runs.

| Payment workload | Payments alone | With Qwen |
| --- | ---: | ---: |
| Native, 3 payments and the archived sample | 2.925 s | 2.134 s |
| Native, 1 payment | 2.271 s | 2.094 s |
| Standard EVM, 1 payment | 2.299 s | 2.313 s |
| Protected EVM, 1 payment | 2.031 s | 2.185 s |
| Native, 3 payments and synthetic hashes | 2.964 s | 2.383 s |
| Native, 1,000 payments | 2.570 s | 2.685 s |
| Native, 3,000 payments | 2.963 s | 2.956 s |
| Native, 10,000 payments | 4.266 s | 4.397 s |

The scheduled starts were five seconds apart. Times include reading the pre-signed payments, constructing the Merkle tree from prepared hashes, copying the previous database, previewing the batch and committing through four validator processes. Signing payments, computing answers, checking AI signatures, remote RPC, producing inclusion paths and the post-run audit were outside that measurement. The two columns used fresh payments with equivalent workloads and alternating order. Each row has one timing pair. The results cannot establish sustained throughput or a speedup.

In a separate comparison the runner previewed every shared block again from its original snapshot with **exactly the same signed payments** and no commitment. All eight comparisons matched on state root and gas. All four validators audited their archives and agreed on the final snapshot. The archive reader counted the original transfers. Replay rejected a one-byte change to the first signed commitment and accepted the intact block. The trial also checked seven malformed proposals, attachment fallback and unchanged EVM transaction hashes.

## Mainnet while the test ran

The low-priority staging service used up to six CPUs and 4 GiB of memory on the same host, with a private network, disposable keys, no live validator storage and a dependency on the mainnet timing guard. A separate [read-only observation](mainnet.jsonl) verified the four Category 5 votes per block. The comparison includes blocks proposed and published entirely in each window and spans the full staging service run, including its audits.

| Mainnet timing | Before • 60816–60836 | During • 60837–60855 |
| --- | ---: | ---: |
| Mean proposal interval | 5.000 s | 4.999 s |
| Longest proposal interval | 5.017 s | 5.012 s |
| Mean proposal to last local commit | 2.936 s | 3.195 s |
| Longest gap between public updates | 5.216 s | 5.614 s |

Commit times use the latest of the four validator archive file timestamps. The observed mean increased by 259 ms while the server also ran a second validator fleet. This short comparison cannot isolate the cause. The five-second proposal schedule held. Public updates can still arrive more than five seconds apart.

## Scope and reproduction

The new format is gated by the optional qwen-trial feature and explicitly rejects the mainnet chain ID. The 10,000-transfer format and EVM test ledger are experimental. Mainnet publication would require a coordinated format upgrade, support in live admission, RPC and archive readers, and a durable receipt queue with a way for clients to obtain and authenticate their proofs. The production explorer has no new Qwen transactions from this test.

From the repository root, use the Rust toolchain and Python prerequisites in the [previous trial](../). These checks verify the recorded signatures, commitments and measurements. The logs are observations. Full consensus replay takes place in the private trial run.

```sh
cargo build --release --locked -p arq-cat5 --example ai-certificate
cargo test --locked -p arq-state --features qwen-trial,evm-trial
cargo check --locked -p arq-local-validator --features evm-mainnet
python3 ops/qwen/anchor/shared/test_attach.py
python3 ops/qwen/anchor/shared/check.py
```

For a fresh isolated run use a new private directory outside the checkout. The archive contains disposable signing keys and must remain private. The host needs the ARQ timing guard and the same CPU layout. Follow the [previous observation procedure](../) for mainnet.jsonl.

```sh
python3 ops/qwen/anchor/shared/prepare.py "$PRIVATE_RUN_DIR"
sh ops/qwen/anchor/shared/run.sh "$PRIVATE_RUN_DIR/shared.tgz" ssh "$TRIAL_HOST" > "$PRIVATE_RUN_DIR/trial.jsonl"
python3 ops/qwen/anchor/shared/check.py "$PRIVATE_RUN_DIR"
```

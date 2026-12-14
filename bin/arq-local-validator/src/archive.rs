use super::*;
use arq_consensus::certificates::Phase;
use arq_state::Receipt;
use std::fs::OpenOptions;

const MAGIC: &[u8] = b"ARQ_LOCAL_COMMIT_V1";
const MAGIC_V2: &[u8] = b"ARQ_LOCAL_COMMIT_V2";
pub(super) const MAGIC_V3: &[u8] = b"ARQ_LOCAL_COMMIT_V3";
fn hybrid_height(h: u64) -> bool {
    cfg!(feature = "hybrid-trial") && h > 4
}
const MAX_ARCHIVE: usize = BODY_LIMIT
    + if cfg!(feature = "hybrid-trial") {
        60_004
    } else {
        0
    }
    + 20_000
    + 1
    + 4 * arq_cat5::VOTE_SIZE;
pub(super) fn block_id(committee: &Committee, parent: Id, receipt: &Receipt) -> Id {
    hash(&[
        b"ARQ_LOCAL_BLOCK_V1",
        &committee.id(),
        &parent,
        &receipt.tx_id,
        &receipt.root,
    ])
}
pub(super) fn save(
    dir: &Path,
    encoded: &[u8],
    q: &Certificate,
    extra: &[Vec<u8>],
    ticket: &[u8],
) -> Result<()> {
    let mut b = if hybrid_height(q.ballot.height) {
        MAGIC_V3
    } else if extra.is_empty() {
        MAGIC
    } else {
        MAGIC_V2
    }
    .to_vec();
    b.extend(q.ballot.height.to_le_bytes());
    b.extend(q.ballot.round.to_le_bytes());
    b.extend((encoded.len() as u32).to_le_bytes());
    b.extend(encoded);
    let mut votes = q.votes.clone();
    votes.sort_by_key(|v| v.voter);
    b.push(votes.len() as u8);
    for v in votes {
        b.extend(v.voter.to_le_bytes());
        v.signature.encode(&mut b);
    }
    if !extra.is_empty() {
        b.push(extra.len() as u8);
        for vote in extra {
            b.extend(vote);
        }
    }
    if hybrid_height(q.ballot.height) {
        ensure!(ticket.len() <= 60_000, "ticket too long");
        b.extend((ticket.len() as u32).to_le_bytes());
        b.extend(ticket);
    } else {
        ensure!(ticket.is_empty(), "unexpected admission ticket");
    }
    let archive = dir.join("blocks");
    fs::create_dir_all(&archive)?;
    let path = archive.join(q.ballot.height.to_string());
    let tmp = archive.join("pending");
    let mut f = OpenOptions::new()
        .create(true)
        .truncate(true)
        .write(true)
        .open(&tmp)?;
    f.write_all(&b)?;
    f.sync_all()?;
    fs::rename(tmp, path)?;
    File::open(&archive)?.sync_all()?;
    File::open(dir)?.sync_all()?;
    Ok(())
}
pub(super) fn replay(root: &Path, me: usize, source: &Path, expected: Option<&Path>) -> Result<()> {
    ensure!(me < N, "invalid seat");
    let dir = root.join(format!("val-{me}"));
    let (_, voting) = roster(root)?;
    let c = Committee::new(voting.into_iter().map(|k| (k, 1)).collect())?;
    let store = Store::open(&dir.join("db"))?;
    let mut ledger = store.load()?;
    // The staged catch-up path verifies large batches once under the store
    // lock. The prepared state is dropped if either certificate fails.
    #[cfg(feature = "hybrid-trial")]
    let mut prepared = None;
    #[cfg(feature = "hybrid-trial")]
    let execute = |l: &mut arq_state::Ledger, body: &[u8], dep: Option<&VerifiedDeposit>| {
        if large(body) {
            ensure!(
                category5::required(l.chain(), l.height()),
                "batch requires Category 5"
            );
            let batch = store.prepare_batch(body, l.root())?;
            let receipt = batch.receipt().clone();
            prepared = Some(batch);
            Ok(receipt)
        } else {
            apply_body(l, body, dep)
        }
    };
    #[cfg(not(feature = "hybrid-trial"))]
    let execute = apply_body;
    let (tx, certificate, result, extra, import, ticket) =
        verify_record(root, &dir, &c, &mut ledger, source, execute)?;
    if let Some(path) = expected {
        let candidate = candidate_file(path)?;
        ensure!(
            candidate == tx,
            "certified archive differs from in-flight proposal"
        );
    }
    save(&dir, &tx, &certificate, &extra, &ticket)?;
    #[cfg(feature = "hybrid-trial")]
    let receipt = match prepared {
        Some(batch) => batch.commit(result.tx_id, result.root)?,
        None => commit_body(&store, &tx, import.as_ref())?,
    };
    #[cfg(not(feature = "hybrid-trial"))]
    let receipt = commit_body(&store, &tx, import.as_ref())?;
    ensure!(receipt.root == result.root, "replay root mismatch");
    println!(
        "replayed height={} root={}",
        result.height,
        hex::encode(result.root)
    );
    Ok(())
}

pub(super) fn verify_record(
    root: &Path,
    _dir: &Path,
    c: &Committee,
    ledger: &mut arq_state::Ledger,
    source: &Path,
    execute: impl FnOnce(&mut arq_state::Ledger, &[u8], Option<&VerifiedDeposit>) -> Result<Receipt>,
) -> Result<(
    Vec<u8>,
    Certificate,
    Receipt,
    Vec<Vec<u8>>,
    Option<VerifiedDeposit>,
    Vec<u8>,
)> {
    let mut bytes = vec![];
    File::open(source)?
        .take((MAX_ARCHIVE + 1) as u64)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= MAX_ARCHIVE, "oversized commit archive");
    let mut r = Reader(&bytes);
    let magic = r.take(MAGIC.len())?;
    let height = r.u64()?;
    let strong = category5::required(ledger.chain(), height);
    ensure!(
        magic
            == if hybrid_height(height) {
                MAGIC_V3
            } else if strong {
                MAGIC_V2
            } else {
                MAGIC
            },
        "wrong certificate version for chain height"
    );
    let round = r.u64()?;
    ensure!(
        Some(height) == ledger.height().checked_add(1),
        "nonsequential archive"
    );
    let tx = r.blob(BODY_LIMIT)?;
    let n = usize::from(r.byte()?);
    ensure!((3..=N).contains(&n), "invalid certificate size");
    let mut votes = vec![];
    for _ in 0..n {
        votes.push(Attestation {
            voter: u16::from_le_bytes(r.array()?),
            signature: Signatures::read(&mut r)?,
        });
    }
    let mut extra = Vec::new();
    if strong {
        let n = usize::from(r.byte()?);
        ensure!((3..=N).contains(&n), "invalid Category 5 certificate size");
        for _ in 0..n {
            extra.push(r.take(arq_cat5::VOTE_SIZE)?.to_vec());
        }
    }
    let ticket = if hybrid_height(height) {
        r.blob(60_000)?
    } else {
        vec![]
    };
    r.finish()?;
    let parent = ledger.root();
    #[cfg(feature = "hybrid-trial")]
    let (_, voting, auth) = hybrid::resolve(root, _dir, ledger.chain(), height, parent, &ticket)?;
    #[cfg(feature = "hybrid-trial")]
    let current = Committee::new(voting.into_iter().map(|k| (k, 1)).collect())?;
    #[cfg(feature = "hybrid-trial")]
    let c = if height > 4 { &current } else { c };
    #[cfg(not(feature = "hybrid-trial"))]
    let auth = category5::Authority::default();
    let import = check_deposit(root, &tx)?;
    let result = execute(ledger, &tx, import.as_ref())?;
    let block = block_id(c, parent, &result);
    #[cfg(feature = "hybrid-trial")]
    let block = hybrid::bind(block, &auth);
    let ballot = Ballot {
        chain: ledger.chain(),
        set: c.id(),
        height,
        round,
        phase: Phase::Precommit,
        block: Some(block),
    };
    c.quorum(&ballot, &votes)?;
    if strong {
        let s = auth.statement(ledger.chain(), round, parent, &result)?;
        auth.verify_set(&s, &extra)?;
    }
    Ok((
        tx,
        Certificate { ballot, votes },
        result,
        extra,
        import,
        ticket,
    ))
}

pub(super) fn inspect(root: &Path, height: u64) -> Result<()> {
    use arq_types::Action;
    let (_, voting) = roster(root)?;
    let c = Committee::new(voting.into_iter().map(|k| (k, 1)).collect())?;
    let mut state = Store::open(&root.join("genesis"))?.load()?;
    ensure!(state.height() == 0, "expected genesis state");
    println!("{} {}", hex::encode(state.chain()), hex::encode(c.id()));
    for h in 1..=height {
        let source = root.join("val-0/blocks").join(h.to_string());
        let (envelope, certificate, receipt, _, _, _) = verify_record(
            root,
            &root.join("val-0"),
            &c,
            &mut state,
            &source,
            apply_body,
        )?;
        #[cfg(any(feature = "qwen-trial", feature = "qwen-mainnet"))]
        let envelope = if arq_state::batch::qwen::is_shared(&envelope) {
            let (header, payments) = arq_state::batch::qwen::split(&envelope)?;
            eprintln!("qwen height={} commitment={} body={}", h,
                      hex::encode(header), hex::encode(receipt.tx_id));
            payments.to_vec()
        } else { envelope };
        if envelope.starts_with(deposit::TAG) {
            let fields = &envelope[deposit::TAG.len()..];
            let (receiver, units) = if fields.len() == 81 && fields[0] == 2 {
                (
                    hex::encode(&fields[1..33]),
                    u128::from_le_bytes(fields[33..49].try_into()?),
                )
            } else {
                (deposit::RECEIVER.to_string(), 1_000_000_000_000_000)
            };
            println!(
                "{} {} - wgh0st-deposit {} {} {} {} true",
                h,
                hex::encode(receipt.tx_id),
                hex::encode(receipt.root),
                certificate.votes.len(),
                receiver,
                units
            );
            continue;
        }
        #[cfg(feature = "evm-trial")]
        if envelope.starts_with(arq_state::batch::EVM_TAG) {
            println!("{} {} - evm {} {} - - true", h, hex::encode(receipt.tx_id),
                     hex::encode(receipt.root), certificate.votes.len());
            continue;
        }
        #[cfg(feature="evm-mainnet")]
        if envelope.starts_with(arq_state::batch::LIVE_TAG) {
            println!("{} {} - evm {} {} - - true", h, hex::encode(receipt.tx_id),
                     hex::encode(receipt.root), certificate.votes.len());
            continue;
        }
        #[cfg(feature="evm-mainnet")]
        if envelope.starts_with(arq_state::gpt2::TAG) {
            println!("{} {} - gpt2-archive {} {} {} - true", h, hex::encode(receipt.tx_id),
                     hex::encode(receipt.root), certificate.votes.len(), arq_state::gpt2::CONTRACT);
            continue;
        }
        #[cfg(feature = "ai-trial")]
        if envelope.starts_with(arq_state::ai::TAG) {
            println!("{} {} - ai-step {} {} - {} true", h, hex::encode(receipt.tx_id),
                     hex::encode(receipt.root), certificate.votes.len(), hex::encode(receipt.output));
            continue;
        }
        if batch_body(&envelope) {
            for entry in arq_state::batch::transfers(&envelope)? {
                if let Action::Transfer(to, amount) = entry.tx.action {
                    println!(
                        "{} {} {} transfer {} {} {} {} true",
                        h,
                        hex::encode(hash(&[&entry.encode()?])),
                        hex::encode(entry.tx.sender),
                        hex::encode(receipt.root),
                        certificate.votes.len(),
                        hex::encode(to),
                        amount
                    );
                }
            }
            continue;
        }
        if empty_body(&envelope) {
            println!(
                "{} {} - empty {} {} - - true",
                h,
                hex::encode(receipt.tx_id),
                hex::encode(receipt.root),
                certificate.votes.len()
            );
            continue;
        }
        let envelope = Envelope::decode(&envelope)?;
        let (action, recipient, amount) = match envelope.tx.action {
            Action::Register(_) => ("register", None, None),
            Action::Transfer(to, n) => ("transfer", Some(to), Some(n)),
            Action::Deploy { .. } => ("deploy", receipt.deployed, None),
            Action::Call {
                contract, value, ..
            } => ("call", Some(contract), Some(value)),
            Action::Rotate(..) => ("rotate", None, None),
            Action::WrappedRegister { .. } => ("wgh0st-register", None, None),
            Action::WrappedTransfer { to, units, .. } => ("wgh0st-transfer", Some(to), Some(units)),
            Action::WrappedBurn { units, .. } => ("wgh0st-burn", None, Some(units)),
            _ => bail!("inactive transaction type"),
        };
        println!(
            "{} {} {} {} {} {} {} {} {}",
            h,
            hex::encode(receipt.tx_id),
            hex::encode(envelope.tx.sender),
            action,
            hex::encode(receipt.root),
            certificate.votes.len(),
            recipient.map(hex::encode).unwrap_or_else(|| "-".into()),
            amount.map(|n| n.to_string()).unwrap_or_else(|| "-".into()),
            receipt.success
        );
    }
    Ok(())
}

pub(super) fn audit_seat(root: &Path, me: usize) -> Result<()> {
    ensure!(me < N, "invalid seat");
    let (_, keys) = roster(root)?;
    let c = Committee::new(keys.into_iter().map(|k| (k, 1)).collect())?;
    let dir = root.join(format!("val-{me}"));
    let tip = Store::read_snapshot(&dir.join("db"))?;
    let mut ledger = Store::read_snapshot(&root.join("genesis"))?;
    ensure!(
        ledger.height() == 0 && tip.chain() == ledger.chain(),
        "wrong genesis"
    );
    for h in 1..=tip.height() {
        verify_record(
            root,
            &dir,
            &c,
            &mut ledger,
            &dir.join("blocks").join(h.to_string()),
            apply_body,
        )?;
    }
    ensure!(
        ledger.root() == tip.root(),
        "database and certified history disagree"
    );
    println!(
        "seat={me} certified_height={} root={}",
        tip.height(),
        hex::encode(tip.root())
    );
    Ok(())
}

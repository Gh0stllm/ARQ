use super::*;
use arq_consensus::certificates::Phase;
use arq_state::Receipt;
use std::fs::OpenOptions;

const MAGIC: &[u8] = b"ARQ_LOCAL_COMMIT_V1";
const MAGIC_V2: &[u8] = b"ARQ_LOCAL_COMMIT_V2";
const MAX_ARCHIVE: usize = 80_000 + 1 + 4 * arq_cat5::VOTE_SIZE;
pub(super) fn block_id(committee: &Committee, parent: Id, receipt: &Receipt) -> Id {
    hash(&[
        b"ARQ_LOCAL_BLOCK_V1",
        &committee.id(),
        &parent,
        &receipt.tx_id,
        &receipt.root,
    ])
}
pub(super) fn save(dir: &Path, encoded: &[u8], q: &Certificate, extra: &[Vec<u8>]) -> Result<()> {
    let mut b = if extra.is_empty() { MAGIC } else { MAGIC_V2 }.to_vec();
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
pub(super) fn replay(root: &Path, me: usize, source: &Path) -> Result<()> {
    ensure!(me < N, "invalid seat");
    let dir = root.join(format!("val-{me}"));
    let (_, voting) = roster(root)?;
    let c = Committee::new(voting.into_iter().map(|k| (k, 1)).collect())?;
    let store = Store::open(&dir.join("db"))?;
    let mut ledger = store.load()?;
    let (tx, certificate, result, extra, import) = verify_record(root,&c, &mut ledger, source)?;
    save(&dir, &tx, &certificate, &extra)?;
    let receipt = commit_body(&store, &tx,import.as_ref())?;
    ensure!(receipt.root == result.root, "replay root mismatch");
    println!(
        "replayed height={} root={}",
        result.height,
        hex::encode(result.root)
    );
    Ok(())
}

fn verify_record(
    root:&Path,
    c: &Committee,
    ledger: &mut arq_state::Ledger,
    source: &Path,
) -> Result<(Vec<u8>, Certificate, Receipt, Vec<Vec<u8>>,Option<VerifiedDeposit>)> {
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
        magic == if strong { MAGIC_V2 } else { MAGIC },
        "wrong certificate version for chain height"
    );
    let round = r.u64()?;
    ensure!(
        Some(height) == ledger.height().checked_add(1),
        "nonsequential archive"
    );
    let tx = r.blob(60_000)?;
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
    r.finish()?;
    let parent = ledger.root();
    let import=check_deposit(root,&tx)?;
    let result = apply_body(ledger, &tx,import.as_ref())?;
    let block = block_id(c, parent, &result);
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
        let s = category5::statement(ledger.chain(), round, parent, &result)?;
        category5::verify_set(&s, &extra)?;
    }
    Ok((tx, Certificate { ballot, votes }, result, extra,import))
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
        let (envelope, certificate, receipt, _, _) = verify_record(root,&c, &mut state, &source)?;
        if envelope.starts_with(deposit::TAG) {
            let fields=&envelope[deposit::TAG.len()..];
            let (receiver,units)=if fields.len()==81 && fields[0]==2 {(hex::encode(&fields[1..33]),u128::from_le_bytes(fields[33..49].try_into()?))} else {(deposit::RECEIVER.to_string(),1_000_000_000_000_000)};
            println!("{} {} - wgh0st-deposit {} {} {} {} true",h,hex::encode(receipt.tx_id),hex::encode(receipt.root),certificate.votes.len(),receiver,units);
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
            Action::WrappedRegister {..} => ("wgh0st-register",None,None),
            Action::WrappedTransfer {to,units,..} => ("wgh0st-transfer",Some(to),Some(units)),
            Action::WrappedBurn {units,..} => ("wgh0st-burn",None,Some(units)),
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
        verify_record(root,&c, &mut ledger, &dir.join("blocks").join(h.to_string()))?;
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

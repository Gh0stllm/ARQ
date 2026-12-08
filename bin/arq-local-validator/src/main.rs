//! One healthy-path height for the disposable four-validator local testnet.
use anyhow::{Context, Result, bail, ensure};
use arq_consensus::{
    certificates::{Attestation, Ballot, Committee, signer::Journal},
    round::{Certificate, Proposal, RoundState},
};
use arq_crypto::Keys;
use arq_p2p::{Session, accept, connect};
use arq_state::{deposit::{self, VerifiedDeposit}, disk::Store};
use arq_types::{Envelope, Id, Policy, Reader, Signatures, hash};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    os::unix::net::{UnixListener, UnixStream},
    path::Path,
    time::{Duration, Instant},
};
use zeroize::Zeroizing;

mod archive;
mod category5;
const N: usize = 4;
type Peers = BTreeMap<usize, Session<UnixStream>>;

fn key(path: &Path) -> Result<Keys> {
    let mut b = Zeroizing::new(Vec::with_capacity(4201));
    File::open(path)?.take(4201).read_to_end(&mut b)?;
    Keys::import(&b)
}
fn policy(path: &Path) -> Result<Policy> {
    let b = fs::read(path)?;
    let mut r = Reader(&b);
    let p = Policy::read(&mut r)?;
    r.finish()?;
    Ok(p)
}
fn deadlines(s: &UnixStream) -> Result<()> {
    let t = Some(Duration::from_secs(25));
    s.set_read_timeout(t)?;
    s.set_write_timeout(t)?;
    Ok(())
}
fn mesh(
    bus: &Path,
    me: usize,
    chain: Id,
    local: &Keys,
    network: &[Policy],
    online: &BTreeSet<usize>,
) -> Result<Peers> {
    let socket = |i| bus.join(format!("v{i}.sock"));
    let listener = UnixListener::bind(socket(me))?;
    let mut peers = BTreeMap::new();
    let end = Instant::now() + Duration::from_secs(12);
    for (i, p) in network
        .iter()
        .enumerate()
        .take(me)
        .filter(|(i, _)| online.contains(i))
    {
        let mut s = loop {
            match UnixStream::connect(socket(i)) {
                Ok(s) => break s,
                Err(e)
                    if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::ConnectionRefused)
                        && Instant::now() < end =>
                {
                    std::thread::sleep(Duration::from_millis(10))
                }
                Err(e) => return Err(e.into()),
            }
        };
        deadlines(&s)?;
        s.write_all(&[me as u8])?;
        peers.insert(i, connect(s, chain, local, p)?);
    }
    listener.set_nonblocking(true)?;
    while peers.len() < online.len() - 1 {
        let (mut s, _) = match listener.accept() {
            Ok(v) => v,
            Err(e) if e.kind() == ErrorKind::WouldBlock && Instant::now() < end => {
                std::thread::sleep(Duration::from_millis(5));
                continue;
            }
            Err(e) => return Err(e.into()),
        };
        s.set_nonblocking(false)?;
        deadlines(&s)?;
        let mut claimed = [0];
        s.read_exact(&mut claimed)?;
        let i = usize::from(claimed[0]);
        ensure!(
            i > me && online.contains(&i) && !peers.contains_key(&i),
            "invalid peer slot"
        );
        peers.insert(i, accept(s, chain, local, &network[i])?);
    }
    Ok(peers)
}
fn exchange(peers: &mut Peers, ballot: Ballot, own: Attestation) -> Result<Certificate> {
    let mut wire = Vec::new();
    own.signature.encode(&mut wire);
    for peer in peers.values_mut() {
        peer.send(&wire)?;
    }
    let mut votes = vec![own];
    for (&i, peer) in peers.iter_mut() {
        let b = peer.receive()?;
        let mut r = Reader(&b);
        let signature = Signatures::read(&mut r)?;
        r.finish()?;
        votes.push(Attestation {
            voter: i as u16,
            signature,
        });
    }
    Ok(Certificate { ballot, votes })
}
fn roster(root: &Path) -> Result<(Vec<Policy>, Vec<Policy>)> {
    let public = root.join("public");
    let mut identities = vec![];
    let mut voting = vec![];
    let mut distinct = BTreeSet::new();
    for i in 0..N {
        let node = policy(&public.join(format!("peer-{i}")))?;
        let vote = policy(&public.join(format!("vote-{i}")))?;
        ensure!(
            distinct.insert(node.address()) && distinct.insert(vote.address()),
            "reused identity or voting key"
        );
        identities.push(node);
        voting.push(vote);
    }
    Ok((identities, voting))
}
fn empty_body(bytes: &[u8]) -> bool {
    bytes.starts_with(b"ARQ_EMPTY_BLOCK_V1")
}
fn check_deposit(root:&Path,body:&[u8])->Result<Option<VerifiedDeposit>>{
    if body.starts_with(deposit::TAG) {
        Ok(Some(VerifiedDeposit::verify(body,&root.join("bridge-proofs"))?))
    } else {Ok(None)}
}
fn apply_body(ledger: &mut arq_state::Ledger, bytes: &[u8], import:Option<&VerifiedDeposit>) -> Result<arq_state::Receipt> {
    if let Some(proof) = import { return ledger.admit_deposit(proof); }
    if empty_body(bytes) {
        ensure!(
            ledger.height() >= 4 && category5::required(ledger.chain(), ledger.height()),
            "empty blocks require active mainnet Category 5"
        );
        ledger.advance_empty(bytes)
    } else {
        ledger.apply(&Envelope::decode(bytes)?)
    }
}
fn commit_body(store: &Store, bytes: &[u8], import:Option<&VerifiedDeposit>) -> Result<arq_state::Receipt> {
    if let Some(proof) = import { return store.commit_deposit(proof); }
    if empty_body(bytes) {
        store.commit_empty(bytes)
    } else {
        store.submit(&Envelope::decode(bytes)?)
    }
}
fn run(root: &Path, me: usize, bus: &Path) -> Result<()> {
    ensure!(me < N, "invalid local seat");
    let dir = root.join(format!("val-{me}"));
    let k = key(&dir.join("vote.arqkey"))?;
    let net = key(&dir.join("peer.arqkey"))?;
    let (identities, voting) = roster(root)?;
    ensure!(
        identities[me] == net.policy() && voting[me] == k.policy(),
        "local key mismatch"
    );
    let committee = Committee::new(voting.into_iter().map(|k| (k, 1)).collect())?;
    let store = Store::open(&dir.join("db"))?;
    let mut candidate = store.load()?;
    let parent = candidate.root();
    let chain = candidate.chain();
    let height = candidate
        .height()
        .checked_add(1)
        .context("height overflow")?;
    let mut rounds = RoundState::new(&committee, chain, height);
    let online: BTreeSet<usize> = fs::read_to_string(bus.join("participants"))?
        .split_whitespace()
        .map(str::parse)
        .collect::<Result<_, _>>()?;
    ensure!(
        online.contains(&me) && online.len() >= 3 && online.iter().all(|i| *i < N),
        "invalid local participant list"
    );
    while !online.contains(&rounds.proposer()) {
        rounds.timeout()?;
    }
    let leader = rounds.proposer();
    let mut peers = mesh(bus, me, chain, &net, &identities, &online)?;
    let (bytes, offered) = if me == leader {
        let mut b = vec![];
        File::open(bus.join("candidate.tx"))?
            .take(60_001)
            .read_to_end(&mut b)?;
        ensure!(b.len() <= 60_000, "local proposal exceeds one record");
        (b, None)
    } else {
        let b = peers
            .get_mut(&leader)
            .context("missing proposer")?
            .receive()?;
        let mut r = Reader(&b);
        let claimed = r.array()?;
        let signature = Signatures::read(&mut r)?;
        let tx = r.blob(60_000)?;
        r.finish()?;
        (tx, Some((claimed, signature)))
    };
    let import=check_deposit(root,&bytes)?;
    let result = apply_body(&mut candidate, &bytes,import.as_ref())?;
    let block = archive::block_id(&committee, parent, &result);
    rounds.validated(block);
    let proposal = if let Some((claimed, signature)) = offered {
        ensure!(claimed == block, "execution disagrees with proposed block");
        Proposal {
            block,
            round: rounds.round(),
            prior: None,
            signature,
        }
    } else {
        let p = Proposal::sign(
            &k,
            chain,
            committee.id(),
            height,
            rounds.round(),
            block,
            None,
        )?;
        let mut b = block.to_vec();
        p.signature.encode(&mut b);
        b.extend((bytes.len() as u32).to_le_bytes());
        b.extend(&bytes);
        for peer in peers.values_mut() {
            peer.send(&b)?;
        }
        p
    };
    let journal_dir = dir.join("signer");
    let mut signer = if height == 1 && !journal_dir.try_exists()? {
        Journal::create(&journal_dir, chain, &k.policy())?
    } else {
        Journal::open(&journal_dir, chain, &k.policy())?
    };
    signer.require_fresh_height(height)?;
    let prev = rounds.prevote(Some(&proposal))?;
    let own = signer.sign(&committee, me as u16, &k, &prev)?;
    let qc = exchange(&mut peers, prev, own)?;
    let pc = rounds.precommit(Some(&qc))?;
    let own = signer.sign(&committee, me as u16, &k, &pc)?;
    let qc = exchange(&mut peers, pc, own)?;
    ensure!(rounds.commit(&qc)? == block, "conflicting decision");
    let extra = if category5::required(chain, height) {
        let statement = category5::statement(chain, qc.ballot.round, parent, &result)?;
        category5::collect(&mut peers, me, &statement)?
    } else {
        Vec::new()
    };
    archive::save(&dir, &bytes, &qc, &extra)?;
    let receipt = commit_body(&store, &bytes,import.as_ref())?;
    ensure!(
        receipt.root == result.root,
        "database root differs from certified result"
    );
    println!(
        "height={} root={} block={} votes={}",
        height,
        hex::encode(receipt.root),
        hex::encode(block),
        qc.votes.len()
    );
    Ok(())
}
fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if let [cmd, root, candidate] = args.as_slice() && cmd=="preview-deposit" {
        let root=Path::new(root);
        let mut body=vec![];
        File::open(candidate)?.take(128).read_to_end(&mut body)?;
        let import=check_deposit(root,&body)?.context("expected bridge deposit body")?;
        let mut state=Store::read_snapshot(&root.join("val-0/db"))?;
        let r=state.admit_deposit(&import)?;
        println!("height={} success=true gas=0 tx={} root={} output= events=0 deployed=",r.height,hex::encode(r.tx_id),hex::encode(r.root));
        return Ok(());
    }
    if let [cmd, db] = args.as_slice()
        && cmd == "preview-empty"
    {
        let mut ledger = Store::read_snapshot(Path::new(db))?;
        let body = ledger.empty_body()?;
        let r = apply_body(&mut ledger, &body,None)?;
        println!(
            "body={} height={} success=true gas=0 tx={} root={} output= events=0 deployed=",
            hex::encode(body),
            r.height,
            hex::encode(r.tx_id),
            hex::encode(r.root)
        );
        return Ok(());
    }
    if let [cmd, root, seat] = args.as_slice()
        && cmd == "audit-seat"
    {
        return archive::audit_seat(Path::new(root), seat.parse()?);
    }
    if let [cmd, root, height] = args.as_slice()
        && cmd == "inspect-archive"
    {
        return archive::inspect(Path::new(root), height.parse()?);
    }
    if let [cmd, root, seat, source] = args.as_slice()
        && cmd == "replay"
    {
        return archive::replay(Path::new(root), seat.parse()?, Path::new(source));
    }
    let [root, seat, bus] = args.as_slice() else {
        bail!("arq-local-validator TESTNET_DIR SEAT ROUND_DIR")
    };
    run(Path::new(root), seat.parse()?, Path::new(bus))
}

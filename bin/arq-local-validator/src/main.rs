//! One healthy-path height for the disposable four-validator local testnet.
use anyhow::{Context, Result, bail, ensure};
use arq_consensus::{
    certificates::{Attestation, Ballot, Committee, signer::Journal},
    round::{Certificate, Proposal, RoundState},
};
use arq_crypto::Keys;
use arq_p2p::{Session, accept, connect};
use arq_state::{
    deposit::{self, VerifiedDeposit},
    disk::Store,
};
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
#[cfg(feature = "hybrid-trial")]
mod hybrid;
#[cfg(feature = "large-batches")]
mod pack;
mod recovery;
mod seat_service;
mod transition;
use arq_consensus::certificates::Phase;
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
// V2 is opt-in. The fleet already shares an immutable round file. Each seat
// reads it independently and checks the authenticated leader's block ID,
// which binds the exact body hash, parent and new root. No larger P2P records.
const BODY_LIMIT: usize = if cfg!(feature = "large-batches") {
    arq_state::batch::MAX_BYTES
} else {
    #[cfg(feature="evm-mainnet")]
    { arq_state::gpt2::LIMIT }
    #[cfg(not(feature="evm-mainnet"))]
    { 60_000 }
};
fn large(bytes: &[u8]) -> bool {
    #[cfg(feature = "qwen-trial")]
    if arq_state::batch::qwen::large(bytes) { return true; }
    #[cfg(feature = "ai-trial")]
    if bytes.starts_with(arq_state::ai::TAG) {return true;}
    #[cfg(feature="evm-mainnet")]
    if bytes.starts_with(arq_state::gpt2::TAG) {return true;}
    #[cfg(feature = "evm-trial")]
    if bytes.starts_with(arq_state::batch::EVM_TAG) { return true; }
    cfg!(feature = "large-batches") && bytes.starts_with(arq_state::batch::TAG_V2)
}
fn batch_body(bytes: &[u8]) -> bool {
    #[cfg(feature = "qwen-mainnet")]
    if bytes.starts_with(arq_state::batch::qwen::SMALL) { return true; }
    #[cfg(feature = "qwen-trial")]
    if arq_state::batch::qwen::is_shared(bytes) { return true; }
    #[cfg(feature="evm-mainnet")]
    if bytes.starts_with(arq_state::batch::LIVE_TAG) {return true;}
    bytes.starts_with(arq_state::batch::TAG) || large(bytes)
}
fn candidate_file(path: &Path) -> Result<Vec<u8>> {
    let f = File::open(path)?;
    let size = f.metadata()?.len();
    ensure!(size <= BODY_LIMIT as u64, "oversized candidate");
    let mut b = Vec::with_capacity(size as usize);
    f.take(size + 1).read_to_end(&mut b)?;
    ensure!(
        b.len() == size as usize && (b.len() <= 60_000 || large(&b)),
        "invalid proposal size"
    );
    Ok(b)
}
fn empty_body(bytes: &[u8]) -> bool {
    bytes.starts_with(b"ARQ_EMPTY_BLOCK_V1")
}
fn check_deposit(root: &Path, body: &[u8]) -> Result<Option<VerifiedDeposit>> {
    if body.starts_with(deposit::TAG) {
        Ok(Some(VerifiedDeposit::verify(
            body,
            &root.join("bridge-proofs"),
        )?))
    } else {
        Ok(None)
    }
}
fn apply_body(
    ledger: &mut arq_state::Ledger,
    bytes: &[u8],
    import: Option<&VerifiedDeposit>,
) -> Result<arq_state::Receipt> {
    ensure!(bytes.len() <= 60_000 || large(bytes), "oversized proposal");
    if let Some(proof) = import {
        return ledger.admit_deposit(proof);
    }
    if batch_body(bytes) {
        ensure!(
            category5::required(ledger.chain(), ledger.height()),
            "batch requires Category 5"
        );
        return ledger.apply_transfer_batch(bytes);
    }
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
fn commit_body(
    store: &Store,
    bytes: &[u8],
    import: Option<&VerifiedDeposit>,
) -> Result<arq_state::Receipt> {
    if let Some(proof) = import {
        return store.commit_deposit(proof);
    }
    if empty_body(bytes) {
        store.commit_empty(bytes)
    } else if batch_body(bytes) {
        store.commit_batch(bytes)
    } else {
        store.submit(&Envelope::decode(bytes)?)
    }
}
fn run(root: &Path, me: usize, bus: &Path, recovering: bool) -> Result<()> {
    ensure!(me < N, "invalid local seat");
    let dir = root.join(format!("val-{me}"));
    let k = key(&dir.join("vote.arqkey"))?;
    let net = key(&dir.join("peer.arqkey"))?;
    let store = Store::open(&dir.join("db"))?;
    #[cfg(feature = "qwen-execution-trial")]
    arq_state::ai::set_seat(me)?;
    let mut candidate = store.load()?;
    let parent = candidate.root();
    let chain = candidate.chain();
    let height = candidate
        .height()
        .checked_add(1)
        .context("height overflow")?;
    #[cfg(feature = "hybrid-trial")]
    let (identities, voting, pending) = hybrid::open(root, &dir, chain, height, parent)?;
    #[cfg(not(feature = "hybrid-trial"))]
    let (auth, ticket) = (category5::Authority::default(), Vec::<u8>::new());
    #[cfg(not(feature = "hybrid-trial"))]
    let (identities, voting) = roster(root)?;
    ensure!(
        identities[me] == net.policy() && voting[me] == k.policy(),
        "local key mismatch"
    );
    let committee = Committee::new(voting.into_iter().map(|k| (k, 1)).collect())?;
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
    let mut peers = if recovering {
        Peers::new()
    } else {
        mesh(bus, me, chain, &net, &identities, &online)?
    };
    let path = bus.join("candidate.tx");
    let shared = cfg!(any(feature = "large-batches",feature = "evm-mainnet")) && {
        let mut prefix = Vec::with_capacity(21);
        File::open(&path)?.take(21).read_to_end(&mut prefix)?;
        large(&prefix)
    };
    let mut offered = None;
    let bytes = if me == leader || recovering || shared {
        let body = candidate_file(&path)?;
        ensure!(large(&body) == shared, "proposal changed during read");
        body
    } else {
        let b = peers
            .get_mut(&leader)
            .context("missing proposer")?
            .receive()?;
        let mut r = Reader(&b);
        offered = Some((r.array()?, Signatures::read(&mut r)?));
        let body = r.blob(60_000)?;
        r.finish()?;
        ensure!(!large(&body), "V2 requires shared proposal");
        body
    };
    let import = check_deposit(root, &bytes)?;
    let prepared;
    let normal;
    let result = if shared {
        ensure!(
            category5::required(chain, height - 1),
            "batch requires Category 5"
        );
        prepared = Some(store.prepare_batch(&bytes, parent)?);
        prepared.as_ref().unwrap().receipt()
    } else {
        prepared = None;
        normal = apply_body(&mut candidate, &bytes, import.as_ref())?;
        &normal
    };
    if shared && me != leader && !recovering {
        let b = peers
            .get_mut(&leader)
            .context("missing proposer")?
            .receive()?;
        let mut r = Reader(&b);
        offered = Some((r.array()?, Signatures::read(&mut r)?));
        ensure!(r.array::<32>()? == result.tx_id, "candidate digest differs");
        r.finish()?;
    }
    #[cfg(feature = "hybrid-trial")]
    let (auth, ticket) = pending.finish(bus)?;
    let block = archive::block_id(&committee, parent, result);
    #[cfg(feature = "hybrid-trial")]
    let block = hybrid::bind(block, &auth);
    rounds.validated(block);
    let journal_dir = dir.join("signer");
    let mut signer = if height == 1 && !journal_dir.try_exists()? {
        Journal::create(&journal_dir, chain, &k.policy())?
    } else {
        Journal::open(&journal_dir, chain, &k.policy())?
    };
    let committed_ballot = Ballot {
        chain,
        set: committee.id(),
        height,
        round: rounds.round(),
        phase: Phase::Precommit,
        block: Some(block),
    };
    let prior = if recovering {
        signer.recovery_phase(&committed_ballot, me as u16)?
    } else {
        signer.require_fresh_height(height)?;
        None
    };
    // Store the authenticated proposal before sending it. A resumed proposer
    // always reuses the stored block ID and signature if they exist.
    let proposal = if let Some((claimed, signature)) = offered {
        ensure!(claimed == block, "execution disagrees with proposed block");
        Proposal {
            block,
            round: rounds.round(),
            prior: None,
            signature,
        }
    } else if recovering && (me != leader || recovery::exists(bus, me, "proposal")?) {
        let wire = recovery::load(bus, leader, "proposal")?;
        let mut reader = Reader(&wire);
        ensure!(
            reader.array::<32>()? == block,
            "recovery proposal differs from executed block"
        );
        let signature = Signatures::read(&mut reader)?;
        reader.finish()?;
        Proposal {
            block,
            round: rounds.round(),
            prior: None,
            signature,
        }
    } else {
        let proposal = Proposal::sign(
            &k,
            chain,
            committee.id(),
            height,
            rounds.round(),
            block,
            None,
        )?;
        let mut wire = block.to_vec();
        proposal.signature.encode(&mut wire);
        recovery::persist(bus, me, "proposal", &wire)?;
        if shared {
            wire.extend(result.tx_id);
        } else {
            wire.extend((bytes.len() as u32).to_le_bytes());
            wire.extend(&bytes);
        }
        for peer in peers.values_mut() {
            peer.send(&wire)?;
        }
        proposal
    };
    // This also authenticates the proposer on the recovery path.
    let prev = rounds.prevote(Some(&proposal))?;
    ensure!(prev.block == Some(block), "proposal was not accepted");
    let mut get_certificate = |ballot: Ballot| -> Result<Certificate> {
        let label = recovery::label(&ballot);
        let own = if recovering && recovery::exists(bus, me, label)? {
            ensure!(
                prior == Some(ballot.phase),
                "saved signature is ahead of the signing journal"
            );
            let signature = recovery::signature(&recovery::load(bus, me, label)?)?;
            arq_crypto::verify(
                &k.policy(),
                &ballot.bytes(me as u16),
                arq_consensus::certificates::DOMAIN,
                &signature,
            )?;
            Attestation {
                voter: me as u16,
                signature,
            }
        } else {
            let own = signer.sign(&committee, me as u16, &k, &ballot)?;
            let mut wire = Vec::new();
            own.signature.encode(&mut wire);
            recovery::persist(bus, me, label, &wire)?;
            own
        };
        if recovering {
            recovery::certificate(bus, &online, ballot)
        } else {
            exchange(&mut peers, ballot, own)
        }
    };
    let pc = if prior == Some(Phase::Precommit) {
        // The journal authenticated this exact precommit. Never emit a new
        // prevote after a precommit or advance the journal to a different slot.
        committed_ballot
    } else {
        let qc = get_certificate(prev)?;
        rounds.precommit(Some(&qc))?
    };
    let qc = get_certificate(pc)?;
    ensure!(rounds.commit(&qc)? == block, "conflicting decision");
    let extra = if category5::required(chain, height) {
        let statement = auth.statement(chain, qc.ballot.round, parent, result)?;
        auth.collect(&mut peers, me, &statement, bus, &online, recovering)?
    } else {
        Vec::new()
    };
    archive::save(&dir, &bytes, &qc, &extra, &ticket)?;
    let (tx, expected) = (result.tx_id, result.root);
    let receipt = match prepared {
        Some(batch) => batch.commit(tx, expected)?,
        None => commit_body(&store, &bytes, import.as_ref())?,
    };
    ensure!(
        receipt.root == expected,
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
// Verify the parent, both handover quorums and every successor against a
// private in-memory copy. No signer or writable store is opened.
fn audit_successors(root: &Path, bundle: &Path, blocks: &Path, last:u64, seat:usize) -> Result<()> {
    ensure!(seat<12, "bad replay seat");
    #[cfg(feature="qwen-execution-trial")]
    // The replay worker uses one of four local kernel sockets on each host.
    // Keep the global voter identity intact for every signing and audit check.
    arq_state::ai::set_seat(seat % 4)?;
    let mut ledger=Store::read_snapshot(&root.join("genesis/checkpoint"))?;
    let start=ledger.height();
    ensure!(last>start && last<=9_007_199_254_740_991,"invalid final height");
    let mut epoch=arq_local_validator::handoff::verified_successor(bundle,ledger.chain(),start,ledger.root())?;
    for h in start+1..=last {
        let buf=seat_service::read_cert(&blocks.join(h.to_string()))?;
        epoch.replay(&mut ledger,&buf,|state,body|{
            let import=check_deposit(root,body)?;
            apply_body(state,body,import.as_ref())
        })?;
    }
    println!("successor_verified={} height={} root={} activated=false",last-start,last,hex::encode(ledger.root()));
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if let [cmd, root] = args.as_slice() && cmd == "assemble-transition" {
        return transition::assemble(Path::new(root));
    }
    if let [cmd, root, seat, height, digest] = args.as_slice()
        && matches!(cmd.as_str(), "check-transition" | "seal-transition")
    {
        return transition::run(Path::new(root),seat.parse()?,height.parse()?,digest,cmd=="seal-transition");
    }
    #[cfg(feature = "model-archive")]
    if let [cmd,root,seat,pin]=args.as_slice() && cmd=="check-archive-resume" {
        return seat_service::check_resume(Path::new(root),seat.parse()?,Path::new(pin));
    }
    if let [cmd,root,seat]=args.as_slice() && cmd=="successor-service" {
        return seat_service::serve(Path::new(root),seat.parse()?);
    }
    if let [cmd,group,exports]=args.as_slice() && matches!(cmd.as_str(),"check-standby"|"initialize-standby") {
        return arq_local_validator::handoff::standby_group(Path::new(group),Path::new(exports),cmd=="initialize-standby");
    }
    // Validate every kind of candidate through the normal execution path.
    // The peer cannot supply a receipt or replace the local parent or proof directory.
    if let [cmd, root, db, local, next, parent, file] = args.as_slice()
        && cmd == "check-candidate"
    {
        let seat = local.parse::<usize>()?;
        ensure!(seat < 12, "unknown validator");
        #[cfg(feature="qwen-execution-trial")]
        arq_state::ai::set_seat(seat % 4)?;
        let mut ledger = Store::read_snapshot(Path::new(db))?;
        let h: u64 = next.parse()?;
        ensure!(ledger.height().checked_add(1) == Some(h) && hex::encode(ledger.root()) == *parent &&
                category5::required(ledger.chain(), ledger.height()), "stale candidate scope");
        let bytes = candidate_file(Path::new(file))?;
        let witness = check_deposit(Path::new(root), &bytes)?;
        let r = apply_body(&mut ledger, &bytes, witness.as_ref())?;
        ensure!(r.success && r.height == h && ledger.height() == h && r.root == ledger.root()
                && r.tx_id == hash(&[&bytes]), "candidate failed execution");
        println!("height={h} parent={parent} tx={} root={} gas={}", hex::encode(r.tx_id), hex::encode(r.root), r.gas);
        return Ok(());
    }
    if let [cmd, db] = args.as_slice() && cmd == "reserve-totals" {
        let state = Store::read_snapshot(Path::new(db))?;
        ensure!(hex::encode(state.chain()) == arq_local_validator::handoff::CHAIN, "wrong network");
        let (supply, fees, spendable, balances, deposits) = state.reserve_totals()?;
        println!("height={} root={} supply={supply} fees={fees} spendable={spendable} balances={balances} deposits={deposits}",
            state.height(), hex::encode(state.root()));
        return Ok(());
    }
    if let [cmd, root, bundle, blocks, last, seat] = args.as_slice()
        && cmd == "audit-successors"
    {
        return audit_successors(Path::new(root),Path::new(bundle),Path::new(blocks),last.parse()?,seat.parse()?);
    }
    if let [cmd, db, bundle] = args.as_slice()
        && cmd == "verify-handoff"
    {
        // Read an atomically published checkpoint. Never acquire a signer or writer.
        let state = Store::read_snapshot(Path::new(db))?;
        arq_local_validator::handoff::verify_file(
            Path::new(bundle), state.chain(), state.height(), state.root(),
        )?;
        println!("endorsements=verified checkpoint={} root={} first={} activated=false",
            state.height(), hex::encode(state.root()), state.height()+1);
        return Ok(());
    }
    #[cfg(feature = "model-execution")]
    if let [cmd, db] = args.as_slice() && cmd == "model-work" {
        let state = Store::read_snapshot(Path::new(db))?;
        if let Some(work) = state.model_work() {
            println!("{work}");
        }
        return Ok(());
    }
    #[cfg(feature = "ai-trial")]
    if let [cmd, db] = args.as_slice() && cmd == "ai-view" {
        let state = Store::read_snapshot(Path::new(db))?;
        println!("height={} root={} {}",state.height(),hex::encode(state.root()),state.ai_view());
        return Ok(());
    }
    #[cfg(feature="evm-mainnet")]
    if let [cmd, db, rest @ ..] = args.as_slice()
        && cmd == "live-view" && rest.len() <= 1
    {
        let state = Store::read_snapshot(Path::new(db))?;
        println!("{}",state.live_view(rest.first().map(String::as_str))?);
        return Ok(());
    }
    #[cfg(feature = "evm-trial")]
    if let [cmd, db, rest @ ..] = args.as_slice()
        && cmd == "evm-view" && rest.len() <= 1
    {
        let state = Store::read_snapshot(Path::new(db))?;
        println!("{}", state.evm_view(rest.first().map(String::as_str))?);
        return Ok(());
    }
    #[cfg(feature = "evm-trial")]
    if let [cmd, db, candidate] = args.as_slice()
        && cmd == "evm-preview"
    {
        let body = candidate_file(Path::new(candidate))?;
        ensure!(body.starts_with(arq_state::batch::EVM_TAG), "expected EVM body");
        let mut ledger = Store::read_snapshot(Path::new(db))?;
        apply_body(&mut ledger, &body, None)?;
        println!("{}", ledger.evm_view(None)?);
        return Ok(());
    }
    #[cfg(feature = "hybrid-trial")]
    if hybrid::cli(&args)? {
        return Ok(());
    }
    #[cfg(feature = "large-batches")]
    if let [cmd, db, out, inputs @ ..] = args.as_slice()
        && cmd == "pack-batch"
    {
        return pack::assemble(db, out, inputs);
    }
    if let [cmd, db, candidate] = args.as_slice()
        && cmd == "preview-batch"
    {
        let body = candidate_file(Path::new(candidate))?;
        let mut ledger = Store::read_snapshot(Path::new(db))?;
        ensure!(batch_body(&body), "expected batch");
        #[cfg(feature="qwen-portable-trial")]
        if body.starts_with(arq_state::ai::TAG) {
            if let Ok(seat) = std::env::var("ARQ_PREVIEW_SEAT") {
                arq_state::ai::set_seat(seat.parse()?)?;
            }
        }
        let r = apply_body(&mut ledger, &body, None)?;
        println!(
            "height={} success=true gas={} tx={} root={} output={} events=0 deployed=",
            r.height,
            r.gas,
            hex::encode(r.tx_id),
            hex::encode(r.root),
            hex::encode(r.output)
        );
        return Ok(());
    }
    if let [cmd, root, candidate] = args.as_slice()
        && cmd == "preview-deposit"
    {
        let root = Path::new(root);
        let mut body = vec![];
        File::open(candidate)?.take(128).read_to_end(&mut body)?;
        let import = check_deposit(root, &body)?.context("expected bridge deposit body")?;
        let mut state = Store::read_snapshot(&root.join("val-0/db"))?;
        let r = state.admit_deposit(&import)?;
        println!(
            "height={} success=true gas=0 tx={} root={} output= events=0 deployed=",
            r.height,
            hex::encode(r.tx_id),
            hex::encode(r.root)
        );
        return Ok(());
    }
    if let [cmd, db] = args.as_slice()
        && cmd == "preview-empty"
    {
        let mut ledger = Store::read_snapshot(Path::new(db))?;
        let body = ledger.empty_body()?;
        let r = apply_body(&mut ledger, &body, None)?;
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
        #[cfg(feature = "qwen-execution-trial")]
        arq_state::ai::set_seat(seat.parse()?)?;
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
        #[cfg(feature="qwen-execution-trial")]
        arq_state::ai::set_seat(seat.parse()?)?;
        return archive::replay(Path::new(root), seat.parse()?, Path::new(source), None);
    }
    if let [cmd, root, seat, source, bus] = args.as_slice()
        && cmd == "replay-round"
    {
        #[cfg(feature="qwen-execution-trial")]
        arq_state::ai::set_seat(seat.parse()?)?;
        return archive::replay(
            Path::new(root),
            seat.parse()?,
            Path::new(source),
            Some(&Path::new(bus).join("candidate.tx")),
        );
    }
    if let [cmd, root, seat, bus] = args.as_slice()
        && cmd == "resume"
    {
        return run(Path::new(root), seat.parse()?, Path::new(bus), true);
    }
    let [root, seat, bus] = args.as_slice() else {
        bail!("arq-local-validator TESTNET_DIR SEAT ROUND_DIR")
    };
    run(Path::new(root), seat.parse()?, Path::new(bus), false)
}

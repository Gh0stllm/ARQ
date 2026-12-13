//! Disposable networks only. An application is recorded alongside a normal
//! block. Both the legacy certificate and the Category 5 certificate commit
//! to it. No changes to the transaction ledger or to mainnet admission.
use super::*;
#[cfg(feature = "random-committee")]
mod draw;
mod enrollment;
use arq_cat5::{SEAT_PK_LEN, Statement, VOTE_SIZE};
use arq_types::Scheme;
use category5::Authority;
use std::io::{Seek, SeekFrom};

const MAINNET: &str = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f";
const WORK: &[u8] = b"ARQ_HYBRID_SHARE_V1";
const LIMIT: usize = 60_000;
type Roles = (Vec<Policy>, Vec<Policy>, Authority);

#[derive(Clone)]
struct Candidate {
    wallet: Policy,
    peer: Policy,
    vote: Policy,
    cat: Vec<u8>,
}
impl Candidate {
    fn read(r: &mut Reader) -> Result<Self> {
        let wallet = Policy::read(r)?;
        let peer = Policy::read(r)?;
        let vote = Policy::read(r)?;
        ensure!(
            [&wallet, &peer, &vote]
                .iter()
                .all(|p| p.scheme() == Scheme::Ml),
            "wrong candidate scheme"
        );
        Ok(Self {
            wallet,
            peer,
            vote,
            cat: r.take(SEAT_PK_LEN)?.to_vec(),
        })
    }
    fn bytes(&self) -> Vec<u8> {
        let mut b = vec![];
        for key in [&self.wallet, &self.peer, &self.vote] {
            key.encode(&mut b)
        }
        b.extend(&self.cat);
        b
    }
    fn id(&self) -> Id {
        hash(&[b"ARQ_APPLICANT_V1", &self.bytes()])
    }
    fn ids(&self) -> [Id; 5] {
        [
            self.wallet.address(),
            self.peer.address(),
            self.vote.address(),
            hash(&[&self.cat[..2592]]),
            hash(&[&self.cat[2592..]]),
        ]
    }
}

fn slot(h: u64) -> usize {
    (((h - 5) / 4) % 4) as usize
}
fn challenge(chain: Id, h: u64, parent: Id, id: Id) -> Id {
    hash(&[b"ARQ_HYBRID_JOB_V1", &chain, &h.to_le_bytes(), &parent, &id])
}
// Same trial hash input and 13-bit share target as miner/work.js.
fn work(seed: Id, address: Id, nonce: u64) -> bool {
    let digest = hash(&[
        b"ARQ/WORK/TRIAL/1/",
        hex::encode(seed).as_bytes(),
        b"/",
        hex::encode(address).as_bytes(),
        b"/",
        &nonce.to_le_bytes(),
    ]);
    digest[0] == 0 && digest[1] < 8 && nonce < (1u64 << 53)
}
fn possession(chain: Id, h: u64, parent: Id, id: Id, proof: Id) -> Statement {
    Statement {
        chain,
        roster: hash(&[b"ARQ_TRIAL_POP_V1", &id]),
        height: h,
        round: u64::MAX,
        parent,
        tx: proof,
        root: id,
        gas: 0,
        success: false,
    }
}

struct State {
    #[cfg(feature = "random-committee")]
    draw: draw::Draw,
    #[cfg(not(feature = "random-committee"))]
    operators: enrollment::Operators,
    peers: Vec<Policy>,
    votes: Vec<Policy>,
    keys: Vec<u8>,
    used: BTreeSet<Id>,
    pending: Option<Candidate>,
    ready: Option<Statement>,
    history: Id,
}
fn members(peers: &[Policy], votes: &[Policy], keys: &[u8]) -> Id {
    let mut b = vec![];
    for i in 0..N {
        peers[i].encode(&mut b);
        votes[i].encode(&mut b)
    }
    hash(&[b"ARQ_TRIAL_MEMBERS_V1", &b, keys])
}
impl State {
    fn bootstrap(root: &Path, chain: Id) -> Result<Self> {
        ensure!(
            hex::encode(chain) != MAINNET && category5::required(chain, 4),
            "disposable chain required"
        );
        let (peers, votes) = roster(root)?;
        let keys = category5::KEYS.to_vec();
        let history = members(&peers, &votes, &keys);
        ensure!(
            Some(hex::encode(history).as_str()) == option_env!("ARQ_TRIAL_MEMBERS"),
            "untrusted founding committee"
        );
        let mut used = BTreeSet::new();
        for p in peers.iter().chain(&votes) {
            ensure!(used.insert(p.address()), "duplicate identity")
        }
        for k in keys.chunks_exact(SEAT_PK_LEN) {
            ensure!(
                used.insert(hash(&[&k[..2592]])) && used.insert(hash(&[&k[2592..]])),
                "duplicate Category 5 key"
            )
        }
        #[cfg(not(feature = "random-committee"))]
        let operators = enrollment::Operators::bootstrap(chain)?;
        #[cfg(feature = "random-committee")]
        let history = hash(&[b"ARQ_DRAW_HISTORY_V1", &history]);
        #[cfg(not(feature = "random-committee"))]
        let history = hash(&[b"ARQ_ENROLL_V1", &history, &operators.commitment()]);
        Ok(Self {
            #[cfg(feature = "random-committee")]
            draw: draw::Draw::default(),
            #[cfg(not(feature = "random-committee"))]
            operators,
            peers,
            votes,
            keys,
            used,
            pending: None,
            ready: None,
            history,
        })
    }
    fn authority(&self, h: u64, ticket: &[u8]) -> Authority {
        if h <= 4 {
            return Authority::default();
        }
        let id = hash(&[
            b"ARQ_HYBRID_ROSTER_V1",
            &self.history,
            #[cfg(not(feature = "random-committee"))]
            &self.operators.commitment(),
            &members(&self.peers, &self.votes, &self.keys),
            &h.to_le_bytes(),
            &hash(&[ticket]),
        ]);
        Authority {
            epoch: Some((id, self.keys.clone())),
        }
    }
    // The caller captures the current authority first. New keys can never
    // authorize their own admission. Empty rounds forfeit the entire window.
    fn advance(&mut self, chain: Id, h: u64, parent: Id, ticket: &[u8]) -> Result<()> {
        if h <= 4 {
            ensure!(ticket.is_empty(), "premature ticket");
            return Ok(());
        }
        #[cfg(feature = "random-committee")]
        if self
            .draw
            .advance(chain, h, parent, ticket, &self.used, &self.votes)?
        {
            self.ready = None;
            self.pending = None;
            return Ok(());
        }
        if ticket.is_empty() {
            #[cfg(not(feature = "random-committee"))]
            self.operators.clear();
            self.ready = None;
            self.pending = None;
            return Ok(());
        }
        let mut r = Reader(ticket);
        if h % 4 == 0 {
            let c = self.pending.as_ref().context("incomplete work window")?;
            ensure!(
                r.byte()? == 2 && r.array::<32>()? == c.id(),
                "handoff mismatch"
            );
            let i = slot(h);
            let statement = self.ready.as_ref().context("missing third challenge")?;
            arq_cat5::trial_verify(statement, i as u8, &c.cat, r.take(VOTE_SIZE)?)?;
            r.finish()?;
            #[cfg(not(feature = "random-committee"))]
            self.operators.activate(i)?;
            self.used.extend(c.ids());
            self.peers[i] = c.peer.clone();
            self.votes[i] = c.vote.clone();
            self.keys[i * SEAT_PK_LEN..(i + 1) * SEAT_PK_LEN].copy_from_slice(&c.cat);
            self.ready = None;
            self.pending = None;
            return Ok(());
        }
        ensure!(r.byte()? == 1, "invalid ticket tag");
        let c = Candidate::read(&mut r)?;
        let mut seen = BTreeSet::new();
        ensure!(
            c.ids()
                .into_iter()
                .all(|id| !self.used.contains(&id) && seen.insert(id)),
            "key reuse"
        );
        if h % 4 != 1 {
            ensure!(
                self.pending.as_ref().map(Candidate::id) == Some(c.id()),
                "work gap or different applicant"
            )
        }
        #[cfg(feature = "random-committee")]
        self.draw.require(h, c.id())?;
        let nonce = r.u64()?;
        let seed = challenge(chain, h, parent, c.id());
        ensure!(work(seed, c.wallet.address(), nonce), "invalid work");
        let proof = hash(&[WORK, &seed, &nonce.to_le_bytes()]);
        for p in [&c.wallet, &c.peer, &c.vote] {
            arq_crypto::verify(p, &proof, WORK, &Signatures::read(&mut r)?)?;
        }
        #[cfg(not(feature = "random-committee"))]
        if h % 4 == 1 {
            self.operators
                .start(chain, h, c.id(), r.take(40 + VOTE_SIZE)?)?;
        }
        // The nominee can sign while the third work block is being finalized.
        // Admission requires that very block in the certified history and a
        // valid dual proof inside the subsequent handoff block.
        self.ready = if h % 4 == 3 {
            Some(possession(
                chain,
                h,
                parent,
                c.id(),
                hash(&[b"ARQ_READY_V1", &self.history, &proof, &hash(&[ticket])]),
            ))
        } else {
            None
        };
        r.finish()?;
        self.pending = Some(c);
        Ok(())
    }
    fn load(root: &Path, dir: &Path, chain: Id, h: u64, parent: Id) -> Result<Self> {
        let mut state = Self::bootstrap(root, chain)?;
        let mut last = None;
        for j in 4..h {
            let path = dir.join("blocks").join(j.to_string());
            let (s, ticket, extra, legacy) = read_certificate(&path, j)?;
            ensure!(
                s.chain == chain && s.height == j && last.is_none_or(|p| p == s.parent),
                "broken certified history"
            );
            let auth = state.authority(j, &ticket);
            if let Some((id, _)) = &auth.epoch {
                ensure!(s.roster == *id, "roster history mismatch")
            } else {
                category5::check_anchor(s.parent)?
            }
            let committee = Committee::new(state.votes.iter().cloned().map(|k| (k, 1)).collect())?;
            let id = hash(&[
                b"ARQ_LOCAL_BLOCK_V1",
                &committee.id(),
                &s.parent,
                &s.tx,
                &s.root,
            ]);
            committee.quorum(
                &Ballot {
                    chain,
                    set: committee.id(),
                    height: j,
                    round: s.round,
                    phase: Phase::Precommit,
                    block: Some(bind(id, &auth)),
                },
                &legacy,
            )?;
            auth.verify_set(&s, &extra)?;
            state.advance(chain, j, s.parent, &ticket)?;
            state.history = hash(&[b"ARQ_HYBRID_HISTORY_V1", &state.history, &s.bytes(0)]);
            last = Some(s.root);
        }
        ensure!(
            last.is_none_or(|p| p == parent),
            "roster does not match ledger tip"
        );
        Ok(state)
    }
}

// Read just the certificates for membership lookup. Full audit and catch-up
// independently re-execute the body in archive::verify_record.
type Proof = (Statement, Vec<u8>, Vec<Vec<u8>>, Vec<Attestation>);
fn read_certificate(path: &Path, h: u64) -> Result<Proof> {
    let mut f = File::open(path)?;
    let mut header = [0u8; 39];
    f.read_exact(&mut header)?;
    let mut r = Reader(&header);
    ensure!(
        r.take(19)?
            == if h == 4 {
                b"ARQ_LOCAL_COMMIT_V2"
            } else {
                archive::MAGIC_V3
            }
            && r.u64()? == h,
        "wrong archive"
    );
    let round = r.u64()?;
    let n = u32::from_le_bytes(r.array()?) as usize;
    ensure!(n <= BODY_LIMIT, "body length");
    f.seek(SeekFrom::Current(n as i64))?;
    let mut tail = vec![];
    f.take(230_001).read_to_end(&mut tail)?;
    ensure!(tail.len() <= 230_000, "oversized proof");
    let mut r = Reader(&tail);
    let count = r.byte()?;
    ensure!((3..=4).contains(&count), "legacy quorum size");
    let mut legacy = vec![];
    for _ in 0..count {
        legacy.push(Attestation {
            voter: u16::from_le_bytes(r.array()?),
            signature: Signatures::read(&mut r)?,
        })
    }
    let count = r.byte()?;
    ensure!((3..=4).contains(&count), "Category 5 quorum size");
    let mut extra = vec![];
    for _ in 0..count {
        extra.push(r.take(VOTE_SIZE)?.to_vec())
    }
    let ticket = if h > 4 { r.blob(LIMIT)? } else { vec![] };
    r.finish()?;
    let mut r = Reader(&extra[0]);
    ensure!(r.take(17)? == b"ARQ_CAT5_BLOCK_V1", "bad domain");
    let s = Statement {
        chain: r.array()?,
        roster: r.array()?,
        height: r.u64()?,
        round: r.u64()?,
        parent: r.array()?,
        tx: r.array()?,
        root: r.array()?,
        gas: r.u64()?,
        success: r.byte()? == 1,
    };
    ensure!(s.round == round, "round mismatch");
    Ok((s, ticket, extra, legacy))
}

pub fn bind(block: Id, auth: &Authority) -> Id {
    match &auth.epoch {
        None => block,
        Some((id, _)) => hash(&[b"ARQ_HYBRID_BLOCK_V1", &block, id]),
    }
}
pub fn resolve(
    root: &Path,
    dir: &Path,
    chain: Id,
    h: u64,
    parent: Id,
    ticket: &[u8],
) -> Result<Roles> {
    let mut state = State::load(root, dir, chain, h, parent)?;
    let auth = state.authority(h, ticket);
    let peers = state.peers.clone();
    let votes = state.votes.clone();
    state.advance(chain, h, parent, ticket)?;
    Ok((peers, votes, auth))
}
fn read(path: &Path) -> Result<Vec<u8>> {
    let mut v = vec![];
    File::open(path)?
        .take((LIMIT + 1) as u64)
        .read_to_end(&mut v)?;
    ensure!(v.len() <= LIMIT, "ticket too long");
    Ok(v)
}
// A standby can produce its dual signature concurrently with independent
// transaction execution. Membership is always resolved before peer auth.
// The ticket must be verified and bound before the first consensus signature.
pub struct Pending {
    state: State,
    chain: Id,
    height: u64,
    parent: Id,
}
pub fn open(
    root: &Path,
    dir: &Path,
    chain: Id,
    height: u64,
    parent: Id,
) -> Result<(Vec<Policy>, Vec<Policy>, Pending)> {
    let state = State::load(root, dir, chain, height, parent)?;
    Ok((
        state.peers.clone(),
        state.votes.clone(),
        Pending {
            state,
            chain,
            height,
            parent,
        },
    ))
}
impl Pending {
    pub fn finish(mut self, bus: &Path) -> Result<(Authority, Vec<u8>)> {
        let ticket = if self.height > 4 {
            // Shared trial coordinator atomically publishes one immutable
            // decision, including an explicit empty file for a skipped window.
            let path = bus.join("admission");
            let deadline = Instant::now() + Duration::from_secs(3);
            while !path.try_exists()? && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(5));
            }
            read(&path)?
        } else {
            vec![]
        };
        let auth = self.state.authority(self.height, &ticket);
        self.state
            .advance(self.chain, self.height, self.parent, &ticket)?;
        Ok((auth, ticket))
    }
}

// Candidate tooling is local to the standby replica. It never needs an
// incumbent's secret keys. The operator chooses which valid ticket to propose.
fn write_new(path: &Path, data: &[u8]) -> Result<()> {
    let mut f = File::create_new(path)?;
    f.write_all(data)?;
    f.sync_all()?;
    Ok(())
}
fn applicant(dir: &Path) -> Result<(Candidate, [Keys; 3])> {
    let keys = [
        key(&dir.join("miner.arqkey"))?,
        key(&dir.join("peer.arqkey"))?,
        key(&dir.join("vote.arqkey"))?,
    ];
    let cat = read(&dir.join("cat/key.pub"))?;
    ensure!(cat.len() == SEAT_PK_LEN, "wrong Category 5 key size");
    let c = Candidate {
        wallet: keys[0].policy(),
        peer: keys[1].policy(),
        vote: keys[2].policy(),
        cat,
    };
    Ok((c, keys))
}
pub fn cli(args: &[String]) -> Result<bool> {
    let [mode, root, i, path, ..] = args else {
        return Ok(false);
    };
    if !mode.starts_with("hybrid-") {
        return Ok(false);
    }
    let i = i.parse::<usize>()?;
    ensure!(i < N, "seat out of range");
    let root = Path::new(root);
    let dir = root.join(format!("val-{i}"));
    let out = Path::new(path);
    let ledger = Store::read_snapshot(&dir.join("db"))?;
    let chain = ledger.chain();
    let parent = ledger.root();
    let h = ledger.height().checked_add(1).context("height overflow")?;
    let mut state = State::load(root, &dir, chain, h, parent)?;
    if enrollment::command(args, &state, &dir, chain, h, out)? {
        return Ok(true);
    }
    #[cfg(feature = "random-committee")]
    if draw::command(mode, &state, &dir, chain, h, parent, i, out)? {
        return Ok(true);
    }
    match mode.as_str() {
        "hybrid-check" => {
            state.advance(chain, h, parent, &read(out)?)?;
            println!("valid height={h}");
        }
        "hybrid-status" => {
            println!(
                "height={} peer={} vote={} category5={}",
                h - 1,
                hex::encode(state.peers[i].address()),
                hex::encode(state.votes[i].address()),
                hex::encode(hash(&[&state.keys[i * SEAT_PK_LEN..(i + 1) * SEAT_PK_LEN]]))
            );
        }
        "hybrid-init" => {
            let (c, _) = applicant(&dir)?;
            ensure!(
                c.ids().iter().all(|id| !state.used.contains(id)),
                "key already used"
            );
            Journal::create(&dir.join("signer"), chain, &c.vote)?;
            println!(
                "candidate={} wallet={} vote={}",
                hex::encode(c.id()),
                hex::encode(c.wallet.address()),
                hex::encode(c.vote.address())
            );
        }
        "hybrid-seal" => {
            ensure!(h > 4 && h % 4 == 3 && i == slot(h), "wrong proof phase");
            let ticket = read(Path::new(args.get(4).context("expected third share")?))?;
            state.advance(chain, h, parent, &ticket)?;
            let (c, _) = applicant(&dir)?;
            let ready = state.ready.context("work incomplete")?;
            ensure!(ready.root == c.id(), "another applicant");
            let mut sk = Zeroizing::new(Vec::new());
            File::open(dir.join("cat/arq-cat5.key"))?
                .take(5025)
                .read_to_end(&mut sk)?;
            let seal = arq_cat5::trial_sign(&ready, i as u8, &sk)?;
            drop(sk);
            arq_cat5::trial_verify(&ready, i as u8, &c.cat, &seal)?;
            write_new(out, &seal)?;
        }
        "hybrid-handoff" => {
            ensure!(h > 4 && h % 4 == 0 && i == slot(h), "not a handoff slot");
            let (c, _) = applicant(&dir)?;
            let mut ticket = vec![2];
            ticket.extend(c.id());
            ticket.extend(read(Path::new(
                args.get(4).context("expected Category 5 proof")?,
            ))?);
            state.advance(chain, h, parent, &ticket)?;
            write_new(out, &ticket)?;
            println!("handoff={} next_height={}", i, h + 1);
        }
        "hybrid-job" | "hybrid-mine" => {
            ensure!(h > 4 && h % 4 != 0 && i == slot(h), "wrong work slot");
            let (c, keys) = applicant(&dir)?;
            let id = c.id();
            let seed = challenge(chain, h, parent, id);
            let addr = c.wallet.address();
            if mode == "hybrid-job" {
                println!("seed={} address={}", hex::encode(seed), hex::encode(addr));
                return Ok(true);
            }
            let nonce = if let Some(raw) = args.get(4) {
                raw.parse()?
            } else {
                (0..1_000_000)
                    .find(|n| work(seed, addr, *n))
                    .context("no share found")?
            };
            ensure!(work(seed, addr, nonce), "invalid work");
            let proof = hash(&[WORK, &seed, &nonce.to_le_bytes()]);
            let mut ticket = vec![1];
            ticket.extend(c.bytes());
            ticket.extend(nonce.to_le_bytes());
            for k in &keys {
                k.sign(&proof, WORK)?.encode(&mut ticket)
            }
            #[cfg(not(feature = "random-committee"))]
            if h % 4 == 1 {
                let permit = read(&dir.join("operator.credential"))?;
                ensure!(permit.len() == 40 + VOTE_SIZE, "invalid credential length");
                ticket.extend(permit);
            }
            state.advance(chain, h, parent, &ticket)?;
            write_new(out, &ticket)?;
            println!(
                "height={h} seat={i} nonce={nonce} seed={} address={}",
                hex::encode(seed),
                hex::encode(addr)
            );
        }
        _ => bail!("unknown hybrid trial command"),
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn trial_work() {
        let seed = [17; 32];
        let address = [34; 32];
        let n = (0..500_000).find(|n| work(seed, address, *n)).unwrap();
        assert_eq!(n, 555);
        assert!(!work(seed, address, 1 << 53));
        assert!(!work([18; 32], address, n));
        assert!(!work(seed, [35; 32], n));
    }
    #[test]
    fn epoch_and_context() {
        assert_eq!(
            (5..=12).map(slot).collect::<Vec<_>>(),
            [0, 0, 0, 0, 1, 1, 1, 1]
        );
        let a = [1; 32];
        let b = [2; 32];
        let seed = challenge(a, 5, b, b);
        for other in [
            challenge(b, 5, b, b),
            challenge(a, 6, b, b),
            challenge(a, 5, a, b),
            challenge(a, 5, b, a),
        ] {
            assert_ne!(seed, other);
        }
        assert!(
            arq_cat5::trial_sign(
                &possession(
                    hex::decode(MAINNET).unwrap().try_into().unwrap(),
                    7,
                    a,
                    b,
                    b
                ),
                0,
                &[]
            )
            .unwrap_err()
            .to_string()
            .contains("trial network")
        );
    }
}

//! Local mining experiment. Mainnet does not import this test target.
use anyhow::{Context, Result, ensure};
use arq_consensus::certificates::{Attestation, Ballot, Committee, DOMAIN, Phase};
use arq_crypto::Keys;
use arq_state::Ledger;
use arq_types::{Action, Envelope, Id, Scheme, TX_DOMAIN, Transaction, hash};
use sha3::{Digest, Sha3_384};
use std::cmp::Reverse;

const DEPTH: usize = 32;
const PERIOD: u64 = 2;
type WorkId = [u8; 48];

fn challenge(chain: Id, parent: WorkId) -> WorkId {
    let mut out = Sha3_384::new()
        .chain_update(b"ARQ_LAB_SEED_V1")
        .chain_update(chain)
        .chain_update(parent)
        .finalize();
    for _ in 1..DEPTH {
        out = Sha3_384::new()
            .chain_update(b"ARQ_LAB_STEP_V1")
            .chain_update(out)
            .finalize();
    }
    out.into()
}

#[derive(Clone)]
struct Header {
    parent: WorkId,
    height: u64,
    tx: Id,
    state: Id,
    miner: Id,
    nonce: u64,
}

impl Header {
    fn digest(&self, seed: WorkId, chain: Id) -> WorkId {
        Sha3_384::new()
            .chain_update(b"ARQ_LAB_WORK_V1")
            .chain_update(seed)
            .chain_update(chain)
            .chain_update(self.parent)
            .chain_update(self.height.to_le_bytes())
            .chain_update(self.miner)
            .chain_update(self.tx)
            .chain_update(self.state)
            .chain_update(self.nonce.to_le_bytes())
            .finalize()
            .into()
    }
}

#[derive(Clone)]
struct Block {
    header: Header,
    body: Envelope,
}

#[derive(Clone, PartialEq, Debug)]
struct Point {
    height: u64,
    id: WorkId,
    root: Id,
}

fn origin(genesis: &Ledger) -> Point {
    let id = Sha3_384::new()
        .chain_update(b"ARQ_LAB_GENESIS_V1")
        .chain_update(genesis.chain())
        .chain_update(genesis.root())
        .finalize()
        .into();
    Point {
        height: 0,
        id,
        root: genesis.root(),
    }
}

#[derive(Clone)]
struct Fork {
    ledger: Ledger,
    blocks: Vec<Block>,
    tip: Point,
}

impl Fork {
    fn new(genesis: &Ledger) -> Self {
        Self {
            ledger: genesis.clone(),
            blocks: Vec::new(),
            tip: origin(genesis),
        }
    }

    fn mine(&mut self, key: &Keys, action: Action, miner: Id) -> Result<()> {
        let sender = key.policy().address();
        let nonce = self
            .ledger
            .account(&sender)
            .context("missing sender")?
            .nonce;
        let tx = Transaction {
            chain: self.ledger.chain(),
            sender,
            nonce,
            policy_version: 0,
            expiry: 100,
            gas_limit: 70_000,
            max_fee_per_gas: 1,
            action,
        };
        let auth = key.sign(&tx.signing_input()?, TX_DOMAIN)?;
        let body = Envelope { tx, auth };
        let mut next = self.ledger.clone();
        ensure!(next.apply(&body)?.success, "fixture payment failed");
        let chain = next.chain();
        let mut header = Header {
            parent: self.tip.id,
            height: next.height(),
            tx: body.id()?,
            state: next.root(),
            miner,
            nonce: 0,
        };
        let seed = challenge(chain, header.parent);
        loop {
            let id = header.digest(seed, chain);
            if id[0] == 0 {
                self.tip = Point {
                    height: header.height,
                    id,
                    root: header.state,
                };
                self.blocks.push(Block { header, body });
                self.ledger = next;
                return Ok(());
            }
            header.nonce = header.nonce.checked_add(1).context("nonce overflow")?;
        }
    }
}

struct Node<'a> {
    genesis: &'a Ledger,
    committee: &'a Committee,
    anchor: Point,
    certificate_id: Id,
}

impl<'a> Node<'a> {
    fn new(genesis: &'a Ledger, committee: &'a Committee) -> Self {
        let anchor = origin(genesis);
        let certificate_id = hash(&[b"ARQ_LAB_FIRST_ANCHOR_V1", &anchor.id, &committee.id()]);
        Self {
            genesis,
            committee,
            anchor,
            certificate_id,
        }
    }

    fn replay(&self, blocks: &[Block]) -> Result<(Ledger, Point)> {
        ensure!(
            blocks.len() as u64 >= self.anchor.height,
            "branch ends before checkpoint"
        );
        let mut ledger = self.genesis.clone();
        let mut tip = origin(self.genesis);
        for block in blocks {
            let h = &block.header;
            ensure!(
                h.parent == tip.id && h.height == tip.height + 1,
                "invalid link"
            );
            ensure!(block.body.id()? == h.tx, "body mismatch");
            let id = h.digest(challenge(ledger.chain(), tip.id), ledger.chain());
            ensure!(id[0] == 0, "insufficient work");
            ledger.apply(&block.body)?;
            ensure!(
                ledger.height() == h.height && ledger.root() == h.state,
                "invalid state commitment"
            );
            tip = Point {
                height: h.height,
                id,
                root: h.state,
            };
            if tip.height == self.anchor.height {
                ensure!(tip == self.anchor, "conflicts with certified history");
            }
        }
        Ok((ledger, tip))
    }

    fn best(&self, histories: &[&[Block]]) -> Result<(Ledger, Point)> {
        // With one fixed 8-bit target, expected chainwork is 256 per valid block.
        histories
            .iter()
            .filter_map(|h| self.replay(h).ok())
            .max_by_key(|(_, tip)| (u128::from(tip.height) * 256, Reverse(tip.id)))
            .context("no eligible history")
    }

    fn ballot(&self, point: &Point) -> Ballot {
        let set = self.committee.id();
        let chain = self.genesis.chain();
        let statement = hash(&[
            b"ARQ_LAB_MINED_CHECKPOINT_V1",
            &origin(self.genesis).id,
            &self.certificate_id,
            &PERIOD.to_le_bytes(),
            &chain,
            &set,
            &point.height.to_le_bytes(),
            &point.id,
            &point.root,
        ]);
        Ballot {
            chain,
            set,
            height: point.height,
            round: 0,
            phase: Phase::Precommit,
            block: Some(statement),
        }
    }

    fn certify(&mut self, blocks: &[Block], votes: &[Attestation]) -> Result<()> {
        ensure!(
            blocks.len() as u64 == self.anchor.height + PERIOD,
            "expected next checkpoint"
        );
        let (_, point) = self.replay(blocks)?;
        let ballot = self.ballot(&point);
        self.committee.quorum(&ballot, votes)?;
        self.certificate_id = ballot.block.context("missing checkpoint statement")?;
        self.anchor = point;
        Ok(())
    }
}

#[test]
fn more_work_wins_only_above_the_certified_payment() -> Result<()> {
    let sender = Keys::generate(Scheme::Ml)?;
    let genesis = Ledger::genesis([71; 32], &[(sender.policy().address(), 2_000_000)])?;
    let keys = (0..4)
        .map(|_| Keys::generate(Scheme::Ml))
        .collect::<Result<Vec<_>>>()?;
    let committee = Committee::new(keys.iter().map(|k| (k.policy(), 1)).collect())?;
    let mut node = Node::new(&genesis, &committee);
    let mut paid = Fork::new(&genesis);
    let miner = [4; 32];
    let recipient = [2; 32];
    let other = [3; 32];
    paid.mine(&sender, Action::Register(sender.policy()), miner)?;
    let mut alternate = paid.clone();
    paid.mine(&sender, Action::Transfer(recipient, 1000), miner)?;
    alternate.mine(&sender, Action::Transfer(other, 1000), miner)?;
    alternate.mine(&sender, Action::Transfer(other, 1), miner)?;
    let candidates = [paid.blocks.as_slice(), alternate.blocks.as_slice()];
    let (ledger, best) = node.best(&candidates)?;
    assert_eq!(best, alternate.tip);
    assert!(ledger.account(&recipient).is_none());

    let ballot = node.ballot(&paid.tip);
    let votes = keys
        .iter()
        .take(3)
        .enumerate()
        .map(|(i, k)| {
            let voter = i as u16;
            Ok(Attestation {
                voter,
                signature: k.sign(&ballot.bytes(voter), DOMAIN)?,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    let old = node.anchor.clone();
    assert!(node.certify(&paid.blocks, &votes[..2]).is_err());
    let duplicates = [votes[0].clone(), votes[0].clone(), votes[1].clone()];
    assert!(node.certify(&paid.blocks, &duplicates).is_err());
    assert!(node.certify(&alternate.blocks[..2], &votes).is_err());
    assert_eq!(node.anchor, old);
    node.certify(&paid.blocks, &votes)?;
    assert!(node.replay(&alternate.blocks).is_err());
    assert!(node.replay(&paid.blocks[..1]).is_err());
    let (ledger, best) = node.best(&candidates)?;
    assert_eq!(best, paid.tip);
    assert_eq!(ledger.account(&recipient).unwrap().balance, 1000);
    paid.mine(&sender, Action::Transfer(recipient, 1), miner)?;
    assert_eq!(
        node.best(&[&alternate.blocks, &paid.blocks])?
            .0
            .account(&recipient)
            .unwrap()
            .balance,
        1001
    );
    Ok(())
}

#[test]
fn mined_work_commits_to_parent_beneficiary_and_body() -> Result<()> {
    let key = Keys::generate(Scheme::Ml)?;
    let ledger = Ledger::genesis([9; 32], &[(key.policy().address(), 2_000_000)])?;
    let mut fork = Fork::new(&ledger);
    fork.mine(&key, Action::Register(key.policy()), [5; 32])?;
    let header = &fork.blocks[0].header;
    let chain = ledger.chain();
    let seed = challenge(chain, header.parent);
    let id = header.digest(seed, chain);
    assert_eq!(id[0], 0);
    let mut rebound = header.clone();
    rebound.parent[0] ^= 1;
    let other_seed = challenge(chain, rebound.parent);
    assert_ne!(other_seed, seed);
    assert_ne!(rebound.digest(other_seed, chain), id);
    for modified in [
        Header {
            miner: [8; 32],
            ..header.clone()
        },
        Header {
            tx: [7; 32],
            ..header.clone()
        },
        Header {
            state: [6; 32],
            ..header.clone()
        },
    ] {
        assert_ne!(modified.digest(seed, chain), id);
    }
    Ok(())
}

// Reference bytes computed independently with Python's hashlib.sha3_384.
#[test]
fn mining_transcript_matches_independent_vector() {
    let header = Header {
        parent: [2; 48],
        height: 7,
        tx: [3; 32],
        state: [4; 32],
        miner: [5; 32],
        nonce: 907,
    };
    let seed = challenge([1; 32], header.parent);
    assert_eq!(
        seed,
        [
            247, 52, 175, 155, 9, 8, 187, 174, 90, 93, 169, 109, 2, 119, 73, 241, 72, 83, 161, 142,
            112, 205, 114, 251, 2, 131, 43, 11, 164, 59, 224, 90, 81, 244, 249, 141, 109, 249, 12,
            30, 58, 28, 233, 121, 243, 215, 38, 114
        ]
    );
    assert_eq!(
        header.digest(seed, [1; 32]),
        [
            0, 220, 63, 122, 4, 43, 17, 186, 253, 143, 92, 35, 136, 13, 15, 163, 193, 80, 93, 70,
            65, 127, 157, 237, 55, 228, 123, 48, 79, 143, 237, 226, 38, 240, 71, 222, 208, 248, 20,
            143, 171, 37, 237, 8, 160, 38, 20, 24
        ]
    );
}

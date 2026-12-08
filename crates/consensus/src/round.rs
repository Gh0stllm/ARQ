//! Single-height round machine. The caller supplies a fixed epoch committee and
//! reports block IDs only after full execution against the agreed parent state.
//! The local driver supplies timeouts. Restarting a participating node also
//! requires recovery of its round and lock state before it can resume voting.
use crate::certificates::{Attestation, Ballot, Committee, Phase};
use anyhow::{Context, Result, ensure};
use arq_crypto::{Keys, verify};
use arq_types::{Id, Signatures};
use std::collections::BTreeSet;

#[derive(Clone)]
pub struct Certificate {
    pub ballot: Ballot,
    pub votes: Vec<Attestation>,
}
pub struct Proposal {
    pub block: Id,
    pub round: u64,
    pub prior: Option<Certificate>,
    pub signature: Signatures,
}
const PROPOSAL: &[u8] = b"ARQ_PROPOSAL_V1";
fn proposal_bytes(
    chain: Id,
    set: Id,
    height: u64,
    round: u64,
    block: Id,
    prior: Option<u64>,
) -> Vec<u8> {
    let mut b = PROPOSAL.to_vec();
    b.extend(chain);
    b.extend(set);
    b.extend(height.to_le_bytes());
    b.extend(round.to_le_bytes());
    b.extend(block);
    if let Some(r) = prior {
        b.push(1);
        b.extend(r.to_le_bytes());
    } else {
        b.push(0)
    }
    b
}
impl Proposal {
    pub fn sign(
        keys: &Keys,
        chain: Id,
        set: Id,
        height: u64,
        round: u64,
        block: Id,
        prior: Option<Certificate>,
    ) -> Result<Self> {
        let bytes = proposal_bytes(
            chain,
            set,
            height,
            round,
            block,
            prior.as_ref().map(|p| p.ballot.round),
        );
        Ok(Self {
            block,
            round,
            prior,
            signature: keys.sign(&bytes, PROPOSAL)?,
        })
    }
}

pub struct RoundState<'a> {
    committee: &'a Committee,
    chain: Id,
    height: u64,
    round: u64,
    // Smooth weighted round-robin credits. Timeouts increment exactly one round.
    credits: Vec<i128>,
    proposer: usize,
    validated: BTreeSet<Id>,
    locked: Option<(u64, Id)>,
    valid: Option<Certificate>,
    prevote: Option<Ballot>,
    precommit: Option<Ballot>,
    committed: Option<Id>,
}
impl<'a> RoundState<'a> {
    pub fn new(committee: &'a Committee, chain: Id, height: u64) -> Self {
        let mut s = Self {
            committee,
            chain,
            height,
            round: 0,
            credits: vec![0; committee.len()],
            proposer: 0,
            validated: BTreeSet::new(),
            locked: None,
            valid: None,
            prevote: None,
            precommit: None,
            committed: None,
        };
        s.select_proposer();
        s
    }
    fn select_proposer(&mut self) {
        let mut best = i128::MIN;
        // Rotate the tie break across heights. The committee count is bounded.
        for j in 0..self.credits.len() {
            let i = (j + (self.height % self.credits.len() as u64) as usize) % self.credits.len();
            self.credits[i] += i128::from(self.committee.weight(i));
            if self.credits[i] > best {
                self.proposer = i;
                best = self.credits[i];
            }
        }
        self.credits[self.proposer] -= self.committee.total_weight() as i128;
    }
    pub fn proposer(&self) -> usize {
        self.proposer
    }
    pub fn round(&self) -> u64 {
        self.round
    }
    pub fn lock(&self) -> Option<(u64, Id)> {
        self.locked
    }
    pub fn valid(&self) -> Option<&Certificate> {
        self.valid.as_ref()
    }
    pub fn validated(&mut self, block: Id) {
        self.validated.insert(block);
    }
    pub fn timeout(&mut self) -> Result<()> {
        ensure!(self.committed.is_none(), "height already committed");
        self.round = self.round.checked_add(1).context("round exhausted")?;
        self.select_proposer();
        self.prevote = None;
        self.precommit = None;
        Ok(())
    }
    fn ballot(&self, phase: Phase, block: Option<Id>) -> Ballot {
        Ballot {
            chain: self.chain,
            set: self.committee.id(),
            height: self.height,
            round: self.round,
            phase,
            block,
        }
    }
    fn check(&self, q: &Certificate, phase: Phase) -> Result<()> {
        let b = &q.ballot;
        ensure!(
            b.chain == self.chain && b.height == self.height && b.phase == phase,
            "wrong certificate scope"
        );
        self.committee.quorum(b, &q.votes)
    }
    // A missing, mistimed or unauthorized proposal can be followed by prevote(None) on timeout.
    pub fn prevote(&mut self, proposal: Option<&Proposal>) -> Result<Ballot> {
        ensure!(self.committed.is_none(), "height already committed");
        if let Some(v) = &self.prevote {
            return Ok(v.clone());
        }
        let mut choice = None;
        if let Some(p) = proposal {
            ensure!(p.round == self.round, "wrong proposal round");
            let prior = p.prior.as_ref().map(|q| q.ballot.round);
            let bytes = proposal_bytes(
                self.chain,
                self.committee.id(),
                self.height,
                self.round,
                p.block,
                prior,
            );
            verify(
                self.committee.key(self.proposer),
                &bytes,
                PROPOSAL,
                &p.signature,
            )?;
            if let Some(q) = &p.prior {
                ensure!(
                    q.ballot.round < self.round && q.ballot.block == Some(p.block),
                    "invalid prior-round proof"
                );
                self.check(q, Phase::Prevote)?;
            }
            let lock_permits = self
                .locked
                .is_none_or(|(r, b)| b == p.block || prior.is_some_and(|pr| pr > r));
            if lock_permits && self.validated.contains(&p.block) {
                choice = Some(p.block);
            }
        }
        let vote = self.ballot(Phase::Prevote, choice);
        self.prevote = Some(vote.clone());
        Ok(vote)
    }
    pub fn observe_prevote_qc(&mut self, q: &Certificate) -> Result<()> {
        self.check(q, Phase::Prevote)?;
        ensure!(q.ballot.round <= self.round, "future round");
        if let Some(id) = q.ballot.block {
            ensure!(
                self.validated.contains(&id),
                "block has not passed execution"
            );
            if self
                .valid
                .as_ref()
                .is_none_or(|prev| prev.ballot.round < q.ballot.round)
            {
                self.valid = Some(q.clone());
            }
        }
        Ok(())
    }
    pub fn precommit(&mut self, proof: Option<&Certificate>) -> Result<Ballot> {
        ensure!(
            self.committed.is_none() && self.prevote.is_some(),
            "prevote must precede precommit"
        );
        if let Some(v) = &self.precommit {
            return Ok(v.clone());
        }
        let mut choice = None;
        if let Some(q) = proof {
            ensure!(
                q.ballot.round == self.round,
                "prevote certificate for wrong round"
            );
            self.observe_prevote_qc(q)?;
            if let Some(id) = q.ballot.block {
                self.locked = Some((self.round, id));
                choice = Some(id);
            }
        }
        let vote = self.ballot(Phase::Precommit, choice);
        self.precommit = Some(vote.clone());
        Ok(vote)
    }
    pub fn commit(&mut self, q: &Certificate) -> Result<Id> {
        self.check(q, Phase::Precommit)?;
        let id = q.ballot.block.context("nil commit")?;
        ensure!(
            self.validated.contains(&id),
            "block has not passed execution"
        );
        ensure!(
            self.committed.is_none_or(|old| old == id),
            "conflicting commit"
        );
        self.committed = Some(id);
        Ok(id)
    }
}

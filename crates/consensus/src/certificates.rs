use anyhow::{Context, Result, ensure};
use arq_crypto::{Keys, verify};
use arq_types::{Id, Policy, Scheme, Signatures, hash};
use std::collections::BTreeSet;

pub const DOMAIN: &[u8] = b"ARQ_VOTE_V1";
pub const MAX_VALIDATORS: usize = 256;
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
#[repr(u8)]
pub enum Phase {
    Prevote = 1,
    Precommit = 2,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Ballot {
    pub chain: Id,
    pub set: Id,
    pub height: u64,
    pub round: u64,
    pub phase: Phase,
    pub block: Option<Id>,
}
impl Ballot {
    pub fn bytes(&self, index: u16) -> Vec<u8> {
        let mut b = DOMAIN.to_vec();
        b.extend(self.chain);
        b.extend(self.set);
        b.extend(self.height.to_le_bytes());
        b.extend(self.round.to_le_bytes());
        b.push(self.phase as u8);
        b.extend(index.to_le_bytes());
        match self.block {
            None => b.push(0),
            Some(id) => {
                b.push(1);
                b.extend(id)
            }
        }
        b
    }
}
#[derive(Clone, Debug)]
pub struct Attestation {
    pub voter: u16,
    pub signature: Signatures,
}
pub struct Committee {
    members: Vec<(Policy, u64)>,
    id: Id,
    total: u128,
}
impl Committee {
    pub(crate) fn len(&self) -> usize {
        self.members.len()
    }
    pub(crate) fn key(&self, seat: usize) -> &Policy {
        &self.members[seat].0
    }
    pub(crate) fn weight(&self, seat: usize) -> u64 {
        self.members[seat].1
    }
    pub(crate) fn total_weight(&self) -> u128 {
        self.total
    }

    /// Member order is part of the epoch configuration and identifies each voter.
    pub fn new(members: Vec<(Policy, u64)>) -> Result<Self> {
        ensure!(
            !members.is_empty() && members.len() <= MAX_VALIDATORS,
            "invalid committee size"
        );
        let mut b = Vec::new();
        let mut seen = BTreeSet::new();
        let mut total = 0u128;
        for (key, stake) in &members {
            ensure!(
                key.scheme() == Scheme::Ml && *stake > 0 && seen.insert(key.address()),
                "invalid or duplicate member"
            );
            key.encode(&mut b);
            b.extend(stake.to_le_bytes());
            total += u128::from(*stake);
        }
        Ok(Self {
            members,
            total,
            id: hash(&[b"ARQ_COMMITTEE_V1", &b]),
        })
    }
    pub fn id(&self) -> Id {
        self.id
    }
    fn check(&self, ballot: &Ballot, vote: &Attestation) -> Result<u64> {
        ensure!(ballot.set == self.id, "wrong validator set");
        let (key, stake) = self
            .members
            .get(usize::from(vote.voter))
            .context("unknown voter")?;
        verify(key, &ballot.bytes(vote.voter), DOMAIN, &vote.signature)?;
        Ok(*stake)
    }
    /// Caller supplies the expected chain, height, round, phase and block from its own state.
    pub fn quorum(&self, expected: &Ballot, votes: &[Attestation]) -> Result<()> {
        ensure!(votes.len() <= self.members.len(), "too many votes");
        let mut seen = BTreeSet::new();
        let mut weight = 0u128;
        for vote in votes {
            ensure!(seen.insert(vote.voter), "duplicate voter");
            weight += u128::from(self.check(expected, vote)?);
        }
        ensure!(3 * weight > 2 * self.total, "insufficient voting power");
        Ok(())
    }
    pub fn equivocation(
        &self,
        a: &Ballot,
        av: &Attestation,
        b: &Ballot,
        bv: &Attestation,
    ) -> Result<()> {
        ensure!(
            av.voter == bv.voter
                && a.chain == b.chain
                && a.height == b.height
                && a.round == b.round
                && a.phase == b.phase
                && a.block != b.block,
            "not a double vote"
        );
        self.check(a, av)?;
        self.check(b, bv)?;
        Ok(())
    }
    fn require_signer(&self, id: u16, k: &Keys) -> Result<()> {
        ensure!(
            self.members.get(usize::from(id)).map(|m| &m.0) == Some(&k.policy()),
            "key does not match committee seat"
        );
        Ok(())
    }
}
pub mod signer;

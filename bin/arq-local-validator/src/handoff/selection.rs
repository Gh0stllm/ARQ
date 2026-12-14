//! A separate, durable candidate lock before ordinary prevotes. The proposer
//! may change, but one seat may authorize just one execution per height.
//! These signatures cannot be used as precommits or as bridge approvals.
use super::*;
use anyhow::Context;
use arq_cat5::Statement;
use arq_consensus::certificates::{Attestation, Ballot, DOMAIN as VOTE, Phase, signer::Journal};
use arq_crypto::Keys;
use arq_state::Receipt;
use arq_types::Reader;

const SELECT: &[u8] = b"ARQ_CANDIDATE_LOCK_V1";
const MIN: usize = 8;

pub struct Candidate<'a> {
    epoch: &'a Successor,
    statement: Statement,
    block: Id,
}
pub struct Selected<'a> {
    candidate: Candidate<'a>,
    voters: BTreeSet<u8>,
}
impl Successor {
    /// Call with the local execution result on a disposable copy of the
    /// verified parent. Never accept a receipt supplied by the proposer.
    pub fn candidate(&self, parent: Id, body: &[u8], receipt: &Receipt) -> Result<Candidate<'_>> {
        ensure!(
            parent == self.root && self.height.checked_add(1) == Some(receipt.height),
            "stale proposal"
        );
        ensure!(
            (1..=36_000_000).contains(&body.len()) && hash(&[body]) == receipt.tx_id,
            "different body"
        );
        ensure!(receipt.success, "rejected execution");
        let block = hash(&[
            b"ARQ_LOCAL_BLOCK_V1",
            &self.committee,
            &parent,
            &receipt.tx_id,
            &receipt.root,
        ]);
        Ok(Candidate {
            epoch: self,
            block,
            statement: Statement {
                chain: self.chain,
                roster: self.roster,
                parent,
                height: receipt.height,
                round: 0,
                tx: receipt.tx_id,
                root: receipt.root,
                gas: receipt.gas,
                success: receipt.success,
            },
        })
    }
}
impl<'a> Candidate<'a> {
    fn message(&self, seat: u8) -> Vec<u8> {
        [SELECT, &self.epoch.committee, &self.statement.bytes(seat)].concat()
    }
    fn ballot(&self) -> Ballot {
        Ballot {
            chain: self.epoch.chain,
            set: self.epoch.committee,
            height: self.statement.height,
            round: 0,
            phase: Phase::Prevote,
            block: Some(self.block),
        }
    }
    pub fn lock(&self, journal: &mut Journal, seat: u8, key: &Keys) -> Result<Vec<u8>> {
        ensure!(
            self.epoch.legacy.get(usize::from(seat)) == Some(&key.policy()),
            "wrong seat"
        );
        let ballot = self.ballot();
        journal.recovery_phase(&ballot, u16::from(seat))?;
        let payload = self.message(seat);
        journal.bind_execution(
            self.epoch.chain,
            &key.policy(),
            ballot.height,
            self.block,
            hash(&[&payload]),
        )?;
        let mut out = vec![seat];
        key.sign(&payload, SELECT)?.encode(&mut out);
        Ok(out)
    }
    pub fn verify(&self, seat: u8, wire: &[u8]) -> Result<()> {
        ensure!(
            wire.len() == 3311 && wire[0] == seat,
            "wrong candidate sender or frame"
        );
        let policy = self
            .epoch
            .legacy
            .get(usize::from(seat))
            .context("unknown seat")?;
        let mut r = Reader(&wire[1..]);
        let sig = Signatures::read(&mut r)?;
        r.finish()?;
        ensure!(sig.scheme() == Scheme::Ml, "wrong scheme");
        arq_crypto::verify(policy, &self.message(seat), SELECT, &sig)
    }
    pub fn select(self, entries: &[(u8, Vec<u8>)]) -> Result<Selected<'a>> {
        ensure!(
            (MIN..=12).contains(&entries.len()),
            "missing proposal quorum"
        );
        let mut voters = BTreeSet::new();
        for (seat, wire) in entries {
            ensure!(voters.insert(*seat), "duplicate selection seat");
            self.verify(*seat, wire)?;
        }
        Ok(Selected {
            candidate: self,
            voters,
        })
    }
}
impl Selected<'_> {
    pub fn check_vote(&self, seat: u8, phase: Phase, vote: &Attestation) -> Result<()> {
        let mut ballot = self.prevote(seat)?;
        ballot.phase = phase;
        let key = self
            .candidate
            .epoch
            .legacy
            .get(usize::from(vote.voter))
            .context("unknown voter")?;
        arq_crypto::verify(key, &ballot.bytes(vote.voter), VOTE, &vote.signature)
    }

    pub fn check_pair(&self, seat: u8, raw: &[u8]) -> Result<()> {
        let start = usize::from(seat) * SEAT_PK_LEN;
        let key = self
            .candidate
            .epoch
            .category
            .get(start..start + SEAT_PK_LEN)
            .context("unknown strong voter")?;
        arq_cat5::verify_successor_vote(self.statement(), seat, key, raw)
    }

    pub fn prevote(&self, seat: u8) -> Result<Ballot> {
        ensure!(self.voters.contains(&seat), "local selection missing");
        Ok(self.candidate.ballot())
    }
    fn quorum(&self, seat: u8, phase: Phase, votes: &[Attestation]) -> Result<Ballot> {
        let mut ballot = self.prevote(seat)?;
        ballot.phase = phase;
        ensure!(
            (MIN..=12).contains(&votes.len()),
            "insufficient votes or excess records"
        );
        let mut seen = BTreeSet::new();
        for vote in votes {
            let i = usize::from(vote.voter);
            ensure!(i < 12 && seen.insert(i), "invalid voter");
            arq_crypto::verify(
                &self.candidate.epoch.legacy[i],
                &ballot.bytes(vote.voter),
                VOTE,
                &vote.signature,
            )?;
        }
        ensure!(seen.contains(&usize::from(seat)), "local vote missing");
        Ok(ballot)
    }

    pub fn vote(
        &self,
        journal: &mut Journal,
        seat: u8,
        key: &Keys,
        prior: Option<&[Attestation]>,
    ) -> Result<Attestation> {
        let mut ballot = self.prevote(seat)?;
        let committee = Committee::new(
            self.candidate
                .epoch
                .legacy
                .iter()
                .cloned()
                .map(|k| (k, 1))
                .collect(),
        )?;
        // Check the durable execution including result fields beyond the legacy block ID.
        self.candidate.lock(journal, seat, key)?;
        if let Some(votes) = prior {
            self.quorum(seat, Phase::Prevote, votes)?;
            ensure!(
                journal.recovery_phase(&ballot, u16::from(seat))?.is_some(),
                "missing durable prevote"
            );
            ballot.phase = Phase::Precommit;
        }
        journal.sign(&committee, u16::from(seat), key, &ballot)
    }

    pub fn category_vote(
        &self,
        journal: &mut Journal,
        seat: u8,
        key: &Keys,
        secret: &[u8],
        precommits: &[Attestation],
    ) -> Result<Vec<u8>> {
        let ballot = self.quorum(seat, Phase::Precommit, precommits)?;
        ensure!(
            journal.recovery_phase(&ballot, u16::from(seat))? == Some(Phase::Precommit),
            "missing durable precommit"
        );
        self.candidate.lock(journal, seat, key)?;
        arq_cat5::sign_successor_vote(
            self.statement(),
            seat,
            &self.candidate.epoch.category,
            secret,
        )
    }

    pub fn statement(&self) -> &Statement {
        &self.candidate.statement
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    #[test]
    fn selection_survives_restart_and_rejects_conflicts() -> Result<()> {
        let keys = (0..12)
            .map(|_| Keys::generate(Scheme::Ml))
            .collect::<Result<Vec<_>>>()?;
        let policies = keys.iter().map(Keys::policy).collect::<Vec<_>>();
        let epoch = Successor {
            boundary: None,
            chain: [1; 32],
            height: 60,
            root: [2; 32],
            committee: committee(&policies)?,
            legacy: policies,
            roster: [3; 32],
            category: vec![],
        };
        let body = b"independently executed";
        let mut receipt = Receipt {
            height: 61,
            tx_id: hash(&[body]),
            root: [4; 32],
            gas: 42,
            success: true,
            output: vec![],
            events: vec![],
            deployed: None,
        };
        let make = |r: &Receipt| epoch.candidate(epoch.root, body, r);
        let path = std::env::temp_dir().join(format!(
            "arq-select-{}",
            hex::encode(keys[0].policy().address())
        ));
        fs::create_dir(&path)?;
        let mut wires = Vec::new();
        for i in 0..12 {
            let mut j = Journal::create(&path.join(i.to_string()), epoch.chain, &keys[i].policy())?;
            let c = make(&receipt)?;
            let sig = c.lock(&mut j, i as u8, &keys[i])?;
            c.verify(i as u8, &sig)?;
            assert!(c.verify(((i + 1) % 12) as u8, &sig).is_err());
            wires.push((i as u8, sig));
        }
        assert!(make(&receipt)?.select(&wires[..7]).is_err());
        for offline in 0..3 {
            let live = wires
                .iter()
                .filter(|(s, _)| *s / 4 != offline)
                .cloned()
                .collect::<Vec<_>>();
            let decision = make(&receipt)?.select(&live)?;
            assert!(decision.prevote(offline * 4).is_err());
            decision.prevote(live[0].0)?;
        }
        let mut copies = wires[..8].to_vec();
        copies[7] = copies[0].clone();
        assert!(make(&receipt)?.select(&copies).is_err());
        let mut j = Journal::open(&path.join("0"), epoch.chain, &keys[0].policy())?;
        let c = make(&receipt)?;
        c.lock(&mut j, 0, &keys[0])?;
        let mut b = c.select(&wires)?.prevote(0)?;
        let committee = Committee::new(epoch.legacy.iter().cloned().map(|p| (p, 1)).collect())?;
        b.round = 1;
        assert!(j.sign(&committee, 0, &keys[0], &b).is_err());
        b.round = 0;
        j.sign(&committee, 0, &keys[0], &b)?;
        receipt.gas += 1;
        assert!(make(&receipt)?.lock(&mut j, 0, &keys[0]).is_err());
        assert!(make(&receipt)?.select(&wires).is_err());
        assert!(epoch.candidate([9; 32], body, &receipt).is_err());
        assert!(epoch.candidate(epoch.root, b"modified", &receipt).is_err());
        receipt.gas -= 1;
        fs::write(path.join("0/execution"), [0u8; 104])?;
        assert!(make(&receipt)?.lock(&mut j, 0, &keys[0]).is_err());
        drop(j);
        fs::remove_dir_all(path)?;
        Ok(())
    }
}

//! Mandatory mainnet finality from height four. The legacy quorum remains an additional check.
use super::*;
use arq_cat5::{Statement, VOTE_SIZE};
use arq_state::Receipt;

const CHAIN_HEX: &str = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f";
const ROSTER_HEX: &str = "f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a";
const ANCHOR: &str = "16697a669035db6fbf83273e49c7f2b521d81875f646d579e72b5e5d3fa18404";
pub(super) const KEYS: &[u8; 4 * 2656] = include_bytes!("mainnet/category5-roster.bin");
pub const FIRST: u64 = 4;

pub fn required(chain: Id, height: u64) -> bool {
    height >= FIRST && hex::encode(chain) == CHAIN_HEX
}
#[derive(Default)]
pub(super) struct Authority {
    #[cfg(feature = "hybrid-trial")]
    pub(super) epoch: Option<(Id, Vec<u8>)>,
}
impl Authority {
    pub fn statement(&self, chain: Id, round: u64, parent: Id, r: &Receipt) -> Result<Statement> {
        ensure!(required(chain, r.height), "wrong Category 5 epoch");
        ensure!(
            r.height != FIRST || hex::encode(parent) == ANCHOR,
            "wrong activation parent"
        );
        let roster = hash(&[b"ARQ_CAT5_ROSTER_V1", &chain, KEYS]);
        ensure!(
            hex::encode(roster) == ROSTER_HEX,
            "Category 5 roster mismatch"
        );
        #[cfg(feature = "hybrid-trial")]
        let roster = self.epoch.as_ref().map_or(roster, |(id, _)| *id);
        Ok(Statement {
            chain,
            roster,
            height: r.height,
            round,
            parent,
            tx: r.tx_id,
            root: r.root,
            gas: r.gas,
            success: r.success,
        })
    }
    fn key_for(&self, seat: u8) -> Result<&[u8]> {
        ensure!(seat < 4, "invalid validator seat");
        let start = seat as usize * 2656;
        #[cfg(feature = "hybrid-trial")]
        if let Some((_, keys)) = &self.epoch {
            return keys
                .get(start..start + 2656)
                .context("truncated epoch keys");
        }
        Ok(&KEYS[start..start + 2656])
    }

    fn verify(&self, s: &Statement, seat: u8, vote: &[u8]) -> Result<()> {
        let key = self.key_for(seat)?;
        #[cfg(feature = "hybrid-trial")]
        if let Some((id, _)) = &self.epoch {
            ensure!(s.roster == *id, "wrong epoch");
            return arq_cat5::trial_verify(s, seat, key, vote);
        }
        arq_cat5::verify(s, seat, key, vote)
    }
    pub fn verify_set(&self, s: &Statement, votes: &[Vec<u8>]) -> Result<()> {
        ensure!((3..=4).contains(&votes.len()), "missing Category 5 quorum");
        let mut seen = BTreeSet::new();
        for vote in votes {
            ensure!(vote.len() == VOTE_SIZE, "malformed Category 5 vote");
            let seat = vote[VOTE_SIZE - 4627 - 29792 - 1];
            ensure!(seen.insert(seat), "duplicate Category 5 voter");
            self.verify(s, seat, vote)?;
        }
        Ok(())
    }
    fn local_vote(&self, me: usize, s: &Statement) -> Result<Vec<u8>> {
        let dir = std::env::var_os("CREDENTIALS_DIRECTORY")
            .context("Category 5 systemd credential unavailable")?;
        let mut secret = Zeroizing::new(Vec::new());
        File::open(Path::new(&dir).join("arq-cat5.key"))?
            .take(5025)
            .read_to_end(&mut secret)?;
        #[cfg(feature = "hybrid-trial")]
        let own = if self.epoch.is_some() {
            arq_cat5::trial_sign(s, me as u8, &secret)?
        } else {
            arq_cat5::sign(s, me as u8, &secret)?
        };
        #[cfg(not(feature = "hybrid-trial"))]
        let own = arq_cat5::sign(s, me as u8, &secret)?;
        drop(secret);
        self.verify(s, me as u8, &own)?;
        Ok(own)
    }

    pub fn collect(
        &self,
        peers: &mut Peers,
        me: usize,
        s: &Statement,
        bus: &Path,
        online: &BTreeSet<usize>,
        recovering: bool,
    ) -> Result<Vec<Vec<u8>>> {
        let own = if recovering && recovery::exists(bus, me, "cat5")? {
            recovery::load(bus, me, "cat5")?
        } else {
            let own = self.local_vote(me, s)?;
            recovery::persist(bus, me, "cat5", &own)?;
            own
        };
        if recovering {
            let mut votes = Vec::new();
            for &seat in online {
                let vote = recovery::load(bus, seat, "cat5")?;
                self.verify(s, seat as u8, &vote)?;
                votes.push(vote);
            }
            self.verify_set(s, &votes)?;
            return Ok(votes);
        }
        for peer in peers.values_mut() {
            peer.send(&own)?;
        }
        let mut votes = vec![own];
        for (&i, peer) in peers.iter_mut() {
            let vote = peer.receive()?;
            if self.verify(s, i as u8, &vote).is_ok() {
                votes.push(vote);
            }
        }
        ensure!(votes.len() >= 3, "insufficient valid Category 5 votes");
        votes.sort_by_key(|v| v[VOTE_SIZE - 4627 - 29792 - 1]);
        Ok(votes)
    }
}

#[cfg(feature = "hybrid-trial")]
pub(super) fn check_anchor(parent: Id) -> Result<()> {
    ensure!(hex::encode(parent) == ANCHOR, "wrong trial anchor");
    Ok(())
}

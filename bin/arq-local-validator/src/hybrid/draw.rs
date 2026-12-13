//! One draw every 24 heights. All inputs are part of certified history.
//! A missing opening can cancel a draw but never selects a substitute.
use super::*;
use std::os::unix::fs::OpenOptionsExt;

const COMMIT: &[u8] = b"ARQ_DRAW_COMMIT_V1";
const APP: usize = 18510;

pub fn epoch(h: u64) -> u64 {
    h.saturating_sub(5) / 24
}
fn phase(h: u64) -> u64 {
    (h - 5) % 24
}

#[derive(Default)]
pub struct Draw {
    pool: BTreeSet<Id>,
    keys: BTreeSet<Id>,
    context: Option<Id>,
    commitments: Option<[Id; N]>,
    winners: Vec<Id>,
    seed: Option<Id>,
}

fn commitment(context: Id, seat: usize, secret: Id) -> Id {
    hash(&[COMMIT, &context, &[seat as u8], &secret])
}
fn select(seed: Id, pool: &BTreeSet<Id>) -> Vec<Id> {
    let mut ranked: Vec<_> = pool
        .iter()
        .map(|id| (hash(&[b"ARQ_DRAW_RANK_V1", &seed, id]), *id))
        .collect();
    ranked.sort_unstable();
    ranked.into_iter().take(N).map(|(_, id)| id).collect()
}
impl Draw {
    fn freeze(&self, chain: Id, h: u64, parent: Id) -> Result<Id> {
        ensure!(self.pool.len() >= N, "insufficient applicants");
        let mut bytes = vec![];
        for id in &self.pool {
            bytes.extend(id)
        }
        Ok(hash(&[
            b"ARQ_DRAW_FREEZE_V1",
            &chain,
            &h.to_le_bytes(),
            &parent,
            &bytes,
        ]))
    }
    pub fn require(&self, h: u64, candidate: Id) -> Result<()> {
        let p = phase(h);
        ensure!(
            p >= 8 && self.winners.get(((p - 8) / 4) as usize) == Some(&candidate),
            "miner not selected"
        );
        Ok(())
    }
    pub fn advance(
        &mut self,
        chain: Id,
        h: u64,
        parent: Id,
        ticket: &[u8],
        used: &BTreeSet<Id>,
        votes: &[Policy],
    ) -> Result<bool> {
        let p = phase(h);
        if p == 0 {
            *self = Self::default()
        }
        if p >= 8 {
            return Ok(false);
        }
        if ticket.is_empty() {
            return Ok(true);
        }
        let mut r = Reader(ticket);
        match p {
            0..=3 => {
                ensure!(r.byte()? == 3, "expected applications");
                let n = r.byte()?;
                ensure!((1..=3).contains(&n), "application count");
                for _ in 0..n {
                    let c = enrollment::read_application(chain, h, r.take(APP)?)?;
                    ensure!(self.pool.insert(c.id()), "duplicate application");
                    for id in c.ids() {
                        ensure!(
                            !used.contains(&id) && self.keys.insert(id),
                            "shared or retired key"
                        )
                    }
                }
            }
            4 => {
                ensure!(r.byte()? == 4, "expected commitments");
                let context = self.freeze(chain, h, parent)?;
                let mut commitments = [[0; 32]; N];
                for (i, value) in commitments.iter_mut().enumerate() {
                    *value = r.array()?;
                    let message = hash(&[COMMIT, &context, &[i as u8], value]);
                    arq_crypto::verify(&votes[i], &message, COMMIT, &Signatures::read(&mut r)?)?;
                }
                self.context = Some(context);
                self.commitments = Some(commitments);
            }
            5 => {
                ensure!(r.byte()? == 5, "expected openings");
                let context = self.context.context("no frozen draw")?;
                let commitments = self.commitments.context("missing commitments")?;
                let mut entropy = Vec::<u8>::new();
                for (i, value) in commitments.iter().enumerate() {
                    let secret = r.array()?;
                    ensure!(commitment(context, i, secret) == *value, "invalid opening");
                    entropy.extend(secret);
                }
                let seed = hash(&[b"ARQ_DRAW_SEED_V1", &context, &entropy]);
                self.winners = select(seed, &self.pool);
                self.seed = Some(seed);
            }
            _ => bail!("draw already closed"),
        }
        r.finish()?;
        Ok(true)
    }
}

// Persist one contribution per chain, height and signer before publishing.
// A retry must recover the prior value, even if a coordinator asks again.
pub fn command(
    mode: &str,
    state: &State,
    dir: &Path,
    chain: Id,
    h: u64,
    parent: Id,
    i: usize,
    out: &Path,
) -> Result<bool> {
    let d = &state.draw;
    if mode == "hybrid-draw" {
        let seed = d.seed.context("no completed draw")?;
        println!(
            "seed={} context={} winners={}",
            hex::encode(seed),
            hex::encode(d.context.unwrap()),
            d.winners
                .iter()
                .map(hex::encode)
                .collect::<Vec<_>>()
                .join(",")
        );
        return Ok(true);
    }
    if !matches!(mode, "hybrid-commit" | "hybrid-reveal") {
        return Ok(false);
    }
    ensure!(h >= 5, "inactive draw");
    let k = key(&dir.join("vote.arqkey"))?;
    ensure!(k.policy() == state.votes[i], "inactive contributor");
    let path = dir.join("signer").join(format!("draw-{}.secret", epoch(h)));
    if mode == "hybrid-commit" {
        ensure!(phase(h) == 4, "not commit phase");
        let context = d.freeze(chain, h, parent)?;
        if !path.try_exists()? {
            let mut secret = Zeroizing::new([0u8; 32]);
            File::open("/dev/urandom")?.read_exact(&mut secret[..])?;
            let mut f = fs::OpenOptions::new()
                .mode(0o600)
                .write(true)
                .create_new(true)
                .open(&path)?;
            f.write_all(&context)?;
            f.write_all(&secret[..])?;
            f.sync_all()?;
            File::open(dir.join("signer"))?.sync_all()?;
        }
    } else {
        ensure!(phase(h) == 5, "not reveal phase")
    }
    let data = Zeroizing::new(read(&path)?);
    let mut r = Reader(&data);
    let context = r.array()?;
    let secret = r.array()?;
    r.finish()?;
    let value = commitment(context, i, secret);
    if mode == "hybrid-commit" {
        ensure!(context == d.freeze(chain, h, parent)?, "draw changed");
        let message = hash(&[COMMIT, &context, &[i as u8], &value]);
        let mut response = value.to_vec();
        k.sign(&message, COMMIT)?.encode(&mut response);
        write_new(out, &response)?;
    } else {
        ensure!(
            Some(context) == d.context
                && d.commitments.context("no certified commitments")?[i] == value,
            "own commitment missing"
        );
        write_new(out, &secret)?;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn order_and_uniqueness() {
        let a = (1..=12).map(|n| [n; 32]).collect();
        let b = (1..=12).rev().map(|n| [n; 32]).collect();
        let mut d = Draw::default();
        for n in 0u64..1000 {
            let seed = hash(&[&n.to_le_bytes()]);
            d.winners = select(seed, &a);
            assert_eq!(d.winners, select(seed, &b));
            assert_eq!(d.winners.iter().collect::<BTreeSet<_>>().len(), 4);
            assert!(d.require(13, d.winners[0]).is_ok());
            assert!(d.require(17, d.winners[0]).is_err());
        }
    }
    #[test]
    fn missing_reveal_and_rollover() {
        let mut d = Draw::default();
        d.pool = (1..=12).map(|n| [n; 32]).collect();
        let prev = d.freeze([1; 32], 9, [2; 32]).unwrap();
        assert_ne!(prev, d.freeze([1; 32], 33, [2; 32]).unwrap());
        d.context = Some(prev);
        d.commitments = Some([[1; 32]; 4]);
        let used = BTreeSet::new();
        assert!(d.advance([1; 32], 10, [2; 32], &[], &used, &[]).unwrap());
        assert!(d.require(13, [1; 32]).is_err());
        assert!(d.advance([1; 32], 11, [2; 32], &[5], &used, &[]).is_err());
        d.winners = vec![[3; 32]; 4];
        d.advance([1; 32], 29, [2; 32], &[], &used, &[]).unwrap();
        assert!(d.winners.is_empty() && d.pool.is_empty() && d.context.is_none());
    }
}

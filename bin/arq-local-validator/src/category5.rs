//! Mandatory mainnet finality from height four. The legacy quorum remains an additional check.
use super::*;
use arq_cat5::{Statement, VOTE_SIZE};
use arq_state::Receipt;

const CHAIN_HEX: &str = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f";
const ROSTER_HEX: &str = "f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a";
const ANCHOR: &str = "16697a669035db6fbf83273e49c7f2b521d81875f646d579e72b5e5d3fa18404";
const KEYS: &[u8; 4 * 2656] = include_bytes!("mainnet/category5-roster.bin");
pub const FIRST: u64 = 4;

pub fn required(chain: Id, height: u64) -> bool {
    height >= FIRST && hex::encode(chain) == CHAIN_HEX
}
pub fn statement(chain: Id, round: u64, parent: Id, r: &Receipt) -> Result<Statement> {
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
fn key_for(seat: u8) -> Result<&'static [u8]> {
    ensure!(seat < 4, "invalid validator seat");
    let start = seat as usize * 2656;
    Ok(&KEYS[start..start + 2656])
}

pub fn verify_set(s: &Statement, votes: &[Vec<u8>]) -> Result<()> {
    ensure!((3..=4).contains(&votes.len()), "missing Category 5 quorum");
    let mut seen = BTreeSet::new();
    for vote in votes {
        ensure!(vote.len() == VOTE_SIZE, "malformed Category 5 vote");
        let seat = vote[VOTE_SIZE - 4627 - 29792 - 1];
        ensure!(seen.insert(seat), "duplicate Category 5 voter");
        arq_cat5::verify(s, seat, key_for(seat)?, vote)?;
    }
    Ok(())
}
pub fn collect(peers: &mut Peers, me: usize, s: &Statement) -> Result<Vec<Vec<u8>>> {
    let dir = std::env::var_os("CREDENTIALS_DIRECTORY")
        .context("Category 5 systemd credential unavailable")?;
    let mut secret = Zeroizing::new(Vec::new());
    File::open(Path::new(&dir).join("arq-cat5.key"))?
        .take(5025)
        .read_to_end(&mut secret)?;
    let own = arq_cat5::sign(s, me as u8, &secret)?;
    drop(secret);
    arq_cat5::verify(s, me as u8, key_for(me as u8)?, &own)?;
    for peer in peers.values_mut() {
        peer.send(&own)?;
    }
    let mut votes = vec![own];
    for (&i, peer) in peers.iter_mut() {
        let vote = peer.receive()?;
        if arq_cat5::verify(s, i as u8, key_for(i as u8)?, &vote).is_ok() {
            votes.push(vote);
        }
    }
    ensure!(votes.len() >= 3, "insufficient valid Category 5 votes");
    votes.sort_by_key(|v| v[VOTE_SIZE - 4627 - 29792 - 1]);
    Ok(votes)
}

//! Verify the public ARQ head without opening a validator database or signer.
use anyhow::{Result, ensure};
use arq_cat5::{SEAT_PK_LEN, Statement, VOTE_SIG_SIZE, VOTE_SIZE};
use arq_consensus::certificates::{Attestation, Ballot, Committee, Phase};
use arq_state::disk::Store;
use arq_types::{Policy, Reader, Signatures, hash};
use std::{collections::BTreeSet, fs, io::Read, path::Path};
const KEYS: &[u8; 4 * SEAT_PK_LEN] = include_bytes!("../src/mainnet/category5-roster.bin");
fn main() -> Result<()> {
    let args: Vec<_> = std::env::args_os().collect();
    ensure!(args.len() == 3, "usage: rabby-view PUBLIC_VIEW VOTING_KEYS");
    let path = Path::new(&args[1]);
    let l = Store::read_snapshot(path)?;
    let chain = l.chain();
    let height = l.height();
    let root = l.root();
    ensure!(
        height >= 4
            && hex::encode(chain)
                == "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f",
        "wrong chain"
    );
    let genesis = fs::read(&args[2])?;
    ensure!(
        hex::encode(hash(&[&genesis]))
            == "b799f455bc996be64100c9fe92b69caf5e97f885cfe1e6872c454ac2b4bd6546",
        "voting keys"
    );
    let mut r = Reader(&genesis);
    let mut members = Vec::new();
    for _ in 0..4 {
        members.push((Policy::read(&mut r)?, 1));
    }
    r.finish()?;
    let c = Committee::new(members)?;
    let mut bytes = Vec::new();
    fs::File::open(path.join(format!("archives/{height}.commit")))?
        .take(37_000_001)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= 37_000_000, "archive limit");
    let mut r = Reader(&bytes);
    ensure!(
        r.take(19)? == b"ARQ_LOCAL_COMMIT_V2" && r.u64()? == height,
        "archive height"
    );
    let round = r.u64()?;
    let tx = hash(&[&r.blob(36_000_000)?]);
    let n = r.byte()?;
    ensure!((3..=4).contains(&n), "precommit quorum");
    let mut votes = Vec::new();
    for _ in 0..n {
        votes.push(Attestation {
            voter: u16::from_le_bytes(r.array()?),
            signature: Signatures::read(&mut r)?,
        });
    }
    let count = r.byte()?;
    ensure!((3..=4).contains(&count), "Category 5 quorum");
    let mut seen = BTreeSet::new();
    let mut first = None;
    let roster = hash(&[b"ARQ_CAT5_ROSTER_V1", &chain, KEYS]);
    for _ in 0..count {
        let vote = r.take(VOTE_SIZE)?;
        let mut v = Reader(&vote[..VOTE_SIZE - VOTE_SIG_SIZE]);
        ensure!(v.take(17)? == b"ARQ_CAT5_BLOCK_V1", "profile");
        ensure!(
            v.array::<32>()? == chain
                && v.array::<32>()? == roster
                && v.u64()? == height
                && v.u64()? == round,
            "network, roster or height"
        );
        let parent = v.array()?;
        ensure!(
            v.array::<32>()? == tx && v.array::<32>()? == root,
            "snapshot or body mismatch"
        );
        let gas = v.u64()?;
        let success = v.byte()?;
        let seat = v.byte()?;
        v.finish()?;
        ensure!(
            success <= 1 && seat < 4 && seen.insert(seat),
            "bad seat or duplicate"
        );
        let s = Statement {
            chain,
            roster,
            parent,
            tx,
            root,
            height,
            round,
            gas,
            success: success == 1,
        };
        ensure!(first.get_or_insert(s.clone()) == &s, "mixed statements");
        let off = usize::from(seat) * SEAT_PK_LEN;
        arq_cat5::verify(&s, seat, &KEYS[off..off + SEAT_PK_LEN], vote)?;
    }
    r.finish()?;
    let parent = first.unwrap().parent;
    let block = hash(&[b"ARQ_LOCAL_BLOCK_V1", &c.id(), &parent, &tx, &root]);
    c.quorum(
        &Ballot {
            chain,
            set: c.id(),
            height,
            round,
            phase: Phase::Precommit,
            block: Some(block),
        },
        &votes,
    )?;
    println!(
        "{} {} {} {} {} {}",
        height,
        hex::encode(root),
        hex::encode(parent),
        hex::encode(tx),
        n,
        seen.iter().map(u8::to_string).collect::<Vec<_>>().join(",")
    );
    for (id, native, wrapped) in l.public_balances() {
        let alias = hash(&[b"ARQ_RABBY_VIEW_V1", &chain, &id]);
        println!(
            "{} {} {} {}",
            hex::encode(id),
            hex::encode(&alias[12..]),
            native,
            wrapped
        );
    }
    Ok(())
}

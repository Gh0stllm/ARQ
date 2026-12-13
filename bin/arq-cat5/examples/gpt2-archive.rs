//! Rebuild the original packed model using only certified mainnet history.
//! Input order: deployment, first call, then the 25 ordered batch certificates.
use anyhow::{Context, Result, ensure};
use arq_cat5::{SEAT_PK_LEN, Statement, VOTE_SIG_SIZE, VOTE_SIZE, roster_digest, verify};
use sha3::{Digest, Sha3_256};
use std::{
    collections::BTreeSet,
    fs,
    io::{Read, Write},
    path::Path,
};
type Id = [u8; 32];
const SIZE: usize = 127716426;
const TARGET: &str = "1af239e8d29debfaccd4acf09cfb252a8c0625714ff4ed3557bed1bd63ae1a35";
const MODEL: &str = "2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1";
const TAG: &[u8] = b"ARQ_GPT2_BATCH_V1";
const DEPLOY: &str = "e7e962ac425c603b2d11f4241b91ff1dfcf2fbf593a9cdc26f22b575f3f76a7c";
const FIRST: &str = "ea133963136fa1cbf4aa7fb29882dd4044a3a4358d6ab600f904a9081766bd83";
fn take<'a>(b: &mut &'a [u8], n: usize) -> Result<&'a [u8]> {
    let (v, tail) = b.split_at_checked(n).context("short record")?;
    *b = tail;
    Ok(v)
}
fn read<const N: usize>(b: &mut &[u8]) -> Result<[u8; N]> {
    Ok(take(b, N)?.try_into()?)
}
fn num(b: &mut &[u8]) -> Result<u64> {
    Ok(u64::from_le_bytes(read(b)?))
}
fn blob<'a>(b: &mut &'a [u8], limit: usize) -> Result<&'a [u8]> {
    let len = u32::from_le_bytes(read(b)?) as usize;
    ensure!(len <= limit, "oversize");
    take(b, len)
}
fn file(name: &str, limit: usize) -> Result<Vec<u8>> {
    let mut b = Vec::new();
    fs::File::open(name)?
        .take(limit as u64 + 1)
        .read_to_end(&mut b)?;
    ensure!(b.len() <= limit, "oversized input");
    Ok(b)
}
fn hash(b: &[u8]) -> Id {
    Sha3_256::digest(b).into()
}
fn certified<'a>(
    mut b: &'a [u8],
    keys: &[[u8; SEAT_PK_LEN]; 4],
) -> Result<(&'a [u8], Statement, usize)> {
    ensure!(
        take(&mut b, 19)? == b"ARQ_LOCAL_COMMIT_V2",
        "archive header"
    );
    let height = num(&mut b)?;
    let round = num(&mut b)?;
    let body = blob(&mut b, 6000000)?;
    let legacy = read::<1>(&mut b)?[0] as usize;
    ensure!((3..=4).contains(&legacy), "legacy count");
    take(&mut b, legacy * 3312)?;
    let count = read::<1>(&mut b)?[0] as usize;
    ensure!(
        (3..=4).contains(&count) && b.len() == count * VOTE_SIZE,
        "certificate length"
    );
    let mut header = &b[..VOTE_SIZE - VOTE_SIG_SIZE];
    take(&mut header, 17)?;
    let chain = read(&mut header)?;
    let roster = roster_digest(&chain, keys);
    take(&mut header, 32 + 16)?;
    let parent = read(&mut header)?;
    take(&mut header, 32)?;
    let root = read(&mut header)?;
    let gas = num(&mut header)?;
    let s = Statement {
        chain,
        roster,
        height,
        round,
        parent,
        tx: hash(body),
        root,
        gas,
        success: true,
    };
    let mut seats = BTreeSet::new();
    for v in b.chunks_exact(VOTE_SIZE) {
        let seat = v[VOTE_SIZE - VOTE_SIG_SIZE - 1];
        ensure!(
            seat < 4 && seats.insert(seat),
            "invalid or duplicate signer"
        );
        verify(&s, seat, &keys[seat as usize], v)?;
    }
    Ok((body, s, count))
}
fn chunk(wire: &[u8], output: &mut Vec<u8>, i: usize) -> Result<()> {
    ensure!(
        i < 2323
            && wire.len() >= 171
            && wire[114] == 3
            && hex::encode(&wire[115..147]) == TARGET
            && wire[147..163] == [0; 16],
        "wrong model call"
    );
    let mut args = &wire[163..];
    let content = blob(&mut args, 55004)?;
    ensure!(
        args.len() == 3310 && args[0] == 1 && content.len() == 4 + (SIZE - output.len()).min(55000),
        "unexpected envelope size"
    );
    ensure!(
        content[..4] == (i as u32).to_le_bytes(),
        "missing, repeated or unordered chunk"
    );
    output.extend(&content[4..]);
    Ok(())
}
fn main() -> Result<()> {
    let a: Vec<_> = std::env::args().collect();
    ensure!(
        a.len() >= 6,
        "usage: gpt2-archive PUBLIC_ROSTER OUTPUT DEPLOY FIRST BATCH ..."
    );
    let mut input = file(&a[1], 4 * SEAT_PK_LEN)?;
    ensure!(input.len() == 4 * SEAT_PK_LEN, "bad roster");
    let mut keys = [[0u8; SEAT_PK_LEN]; 4];
    for (k, v) in keys.iter_mut().zip(input.chunks_exact_mut(SEAT_PK_LEN)) {
        k.copy_from_slice(v)
    }
    let mut data = Vec::with_capacity(SIZE);
    let mut last = 0;
    let mut prior = [0; 32];
    let mut i = 0;
    let mut fees = 0;
    for (index, path) in a[3..].iter().enumerate() {
        let b = file(path, 6300000)?;
        let (mut wire, s, count) = certified(&b, &keys)?;
        ensure!(
            s.height > last && (s.height != last + 1 || s.parent == prior),
            "invalid height or adjacent parent"
        );
        last = s.height;
        prior = s.root;
        let id = hex::encode(s.tx);
        match index {
            0 => ensure!(s.height == 59184 && id == DEPLOY, "wrong manifest"),
            1 => {
                ensure!(s.height == 59185 && id == FIRST, "wrong first call");
                chunk(wire, &mut data, i)?;
                i += 1;
            }
            _ => {
                ensure!(take(&mut wire, TAG.len())? == TAG, "wrong batch tag");
                let n = u16::from_le_bytes(read(&mut wire)?);
                ensure!((1..=96).contains(&n), "batch size");
                for _ in 0..n {
                    chunk(blob(&mut wire, 60000)?, &mut data, i)?;
                    i += 1;
                }
                ensure!(wire.is_empty(), "trailing bytes")
            }
        }
        fees += s.gas;
        println!(
            "height={} body={} dual_votes={} parts={} gas={}",
            last, id, count, i, s.gas
        );
    }
    ensure!(
        i == 2323 && data.len() == SIZE && hex::encode(hash(&data)) == MODEL,
        "full model digest mismatch"
    );
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(Path::new(&a[2]))?;
    output.write_all(&data)?;
    output.sync_all()?;
    println!("sha3_256={MODEL} bytes={SIZE} fees={fees}");
    Ok(())
}

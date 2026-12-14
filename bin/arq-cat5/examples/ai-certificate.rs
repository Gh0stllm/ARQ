//! Disposable Qwen staging certificates. No block signing or transaction interface.
//! "mainnet" strictly verifies four existing block votes against the pinned L1 roster.
use anyhow::{Result, anyhow, bail, ensure};
use arq_cat5::{SEAT_PK_LEN, Statement, VOTE_SIZE, roster_digest, verify};
use fips204::{
    ml_dsa_87 as ml,
    traits::{SerDes as _, Signer as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_256s as slh,
    traits::{SerDes as _, Signer as _, Verifier as _},
};
use sha3::{Digest, Sha3_256};
use std::{
    fs,
    io::{self, Read, Write},
    os::unix::fs::{OpenOptionsExt, PermissionsExt},
    path::Path,
};
use zeroize::Zeroizing;

const DOMAIN: &[u8] = b"ARQ_QWEN_STAGE_V1";
const SIZE: usize = ml::SIG_LEN + slh::SIG_LEN;
type Keys = [[u8; SEAT_PK_LEN]; 4];

fn input(size: usize) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    io::stdin().take((size + 1) as u64).read_to_end(&mut data)?;
    ensure!(data.len() == size, "wrong input length");
    Ok(data)
}
fn roster(dir: &Path) -> Result<Keys> {
    let mut keys = [[0; SEAT_PK_LEN]; 4];
    for i in 0..4 {
        keys[i] = fs::read(dir.join(format!("{i}.pub")))?
            .as_slice()
            .try_into()?;
        for other in &keys[..i] {
            ensure!(
                keys[i][..ml::PK_LEN] != other[..ml::PK_LEN]
                    && keys[i][ml::PK_LEN..] != other[ml::PK_LEN..],
                "duplicate key"
            );
        }
    }
    Ok(keys)
}
fn message(keys: &Keys, claim: &[u8], seat: usize) -> Vec<u8> {
    let mut h = Sha3_256::new();
    h.update(b"ARQ_QWEN_ROSTER_V1");
    for key in keys {
        h.update(key);
    }
    [DOMAIN, &h.finalize()[..], claim, &[seat as u8]].concat()
}
fn vote(dir: &Path, keys: &Keys, seat: usize, claim: &[u8]) -> Result<Vec<u8>> {
    ensure!(seat < 4 && claim.len() == 64);
    let key = dir.join("key.sec");
    ensure!(fs::metadata(&key)?.permissions().mode() & 0o077 == 0);
    ensure!(fs::read(dir.join("key.pub"))? == keys[seat]);
    let secret = Zeroizing::new(fs::read(key)?);
    ensure!(secret.len() == ml::SK_LEN + slh::SK_LEN);
    let a =
        ml::PrivateKey::try_from_bytes(secret[..ml::SK_LEN].try_into()?).map_err(|e| anyhow!(e))?;
    let b = slh::PrivateKey::try_from_bytes(secret[ml::SK_LEN..].try_into()?)
        .map_err(|e| anyhow!(e))?;
    let m = message(keys, claim, seat);
    // A reserved job can never be signed again, even after a process crash.
    let mut lock = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(dir.join(hex::encode(&claim[..32])))?;
    lock.write_all(claim)?;
    lock.sync_all()?;
    fs::File::open(dir)?.sync_all()?;
    let x = a.try_sign(&m, DOMAIN).map_err(|e| anyhow!(e))?;
    let y = b.try_sign(&m, DOMAIN, true).map_err(|e| anyhow!(e))?;
    Ok([x.as_slice(), y.as_slice()].concat())
}
fn check(keys: &Keys, data: &[u8]) -> Result<()> {
    ensure!(data.len() == 64 + 4 * SIZE);
    let (claim, sigs) = data.split_at(64);
    for (seat, (key, sig)) in keys.iter().zip(sigs.chunks_exact(SIZE)).enumerate() {
        let m = message(keys, claim, seat);
        let a =
            ml::PublicKey::try_from_bytes(key[..ml::PK_LEN].try_into()?).map_err(|e| anyhow!(e))?;
        let b = slh::PublicKey::try_from_bytes(key[ml::PK_LEN..].try_into()?)
            .map_err(|e| anyhow!(e))?;
        ensure!(
            a.verify(&m, sig[..ml::SIG_LEN].try_into()?, DOMAIN),
            "ML-DSA-87 failed"
        );
        ensure!(
            b.verify(&m, sig[ml::SIG_LEN..].try_into()?, DOMAIN),
            "SLH-DSA failed"
        );
    }
    Ok(())
}
fn mainnet(keys: &Keys) -> Result<()> {
    // Expected fields are supplied independently from the public receipt and parent.
    let b = input(185 + 4 * VOTE_SIZE)?;
    let chain = b[..32].try_into()?;
    ensure!(b[184] <= 1);
    let stmt = Statement {
        chain,
        roster: roster_digest(&chain, keys),
        height: u64::from_le_bytes(b[64..72].try_into()?),
        round: u64::from_le_bytes(b[72..80].try_into()?),
        parent: b[80..112].try_into()?,
        tx: b[112..144].try_into()?,
        root: b[144..176].try_into()?,
        gas: u64::from_le_bytes(b[176..184].try_into()?),
        success: b[184] == 1,
    };
    ensure!(b[32..64] == stmt.roster);
    for (seat, sig) in b[185..].chunks_exact(VOTE_SIZE).enumerate() {
        verify(&stmt, seat as u8, &keys[seat], sig)?;
    }
    Ok(())
}
// This is a separate release-pinned path. The old verifier stays four-of-four.
fn successor(keyfile: &Path, count: usize) -> Result<()> {
    ensure!((8..=12).contains(&count), "wrong quorum");
    let keys = fs::read(keyfile)?;
    ensure!(keys.len() == 12 * SEAT_PK_LEN, "wrong roster length");
    let b = input(185 + count * VOTE_SIZE)?;
    let roster: [u8; 32] = Sha3_256::new()
        .chain_update(b"ARQ_CAT5_ROSTER_V1")
        .chain_update(&b[..32])
        .chain_update(&keys)
        .finalize()
        .into();
    ensure!(
        hex::encode(roster) == "8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6"
            && b[32..64] == roster
            && b[184] <= 1,
        "wrong successor roster or status"
    );
    let stmt = Statement {
        chain: b[..32].try_into()?,
        roster,
        height: u64::from_le_bytes(b[64..72].try_into()?),
        round: u64::from_le_bytes(b[72..80].try_into()?),
        parent: b[80..112].try_into()?,
        tx: b[112..144].try_into()?,
        root: b[144..176].try_into()?,
        gas: u64::from_le_bytes(b[176..184].try_into()?),
        success: b[184] == 1,
    };
    ensure!(stmt.round == 0, "wrong successor round");
    let mut seen = [false; 12];
    for sig in b[185..].chunks_exact(VOTE_SIZE) {
        let seat = sig[202] as usize;
        ensure!(seat < 12 && !seen[seat], "duplicate or invalid seat");
        seen[seat] = true;
        arq_cat5::verify_successor_vote(
            &stmt,
            seat as u8,
            &keys[seat * SEAT_PK_LEN..(seat + 1) * SEAT_PK_LEN],
            sig,
        )?;
    }
    Ok(())
}
fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let a: Vec<_> = args.iter().map(String::as_str).collect();
    match a.as_slice() {
        ["vote", public, private, seat] => io::stdout().write_all(&vote(
            Path::new(private),
            &roster(Path::new(public))?,
            seat.parse()?,
            &input(64)?,
        )?)?,
        ["check", public] => check(&roster(Path::new(public))?, &input(64 + 4 * SIZE)?)?,
        ["mainnet", public] => mainnet(&roster(Path::new(public))?)?,
        ["successor", public, count] => successor(Path::new(public), count.parse()?)?,
        _ => bail!("unknown certificate command"),
    }
    Ok(())
}

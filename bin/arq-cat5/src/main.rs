use anyhow::{Result, anyhow, bail, ensure};
use arq_crypto::Keys;
use fips204::{
    ml_dsa_87 as ml,
    traits::{SerDes as _, Signer as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_256s as slh,
    traits::{SerDes as _, Signer as _, Verifier as _},
};
use std::{
    fs::{self, DirBuilder, File, OpenOptions},
    io::{Read, Write},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt},
    path::Path,
};
use zeroize::Zeroizing;

const DOMAIN: &[u8] = b"ARQ_CAT5_PAYMENT_V1";
const ENROLL: &[u8] = b"ARQ_CAT5_ENROLL_V1";
const MSG: usize = DOMAIN.len() + 32 * 6 + 8 + 16 + 1;
fn read(path: &Path, n: usize) -> Result<Vec<u8>> {
    let mut b = Vec::new();
    File::open(path)?.take(n as u64 + 1).read_to_end(&mut b)?;
    ensure!(b.len() == n, "unexpected file size");
    Ok(b)
}
fn write_new(path: &Path, data: &[u8]) -> Result<()> {
    let mut f = OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(path)?;
    f.write_all(data)?;
    f.sync_all()?;
    Ok(())
}
fn validate(m: &[u8]) -> Result<()> {
    ensure!(
        m.len() == MSG && m.starts_with(DOMAIN) && m[MSG - 1] < 4,
        "invalid payment statement"
    );
    Ok(())
}
fn keygen(dir: &Path) -> Result<()> {
    DirBuilder::new().mode(0o700).create(dir)?;
    let (mp, ms) = ml::try_keygen().map_err(|e| anyhow!(e))?;
    let (sp, ss) = slh::try_keygen().map_err(|e| anyhow!(e))?;
    let mut secret = Zeroizing::new(Vec::with_capacity(ml::SK_LEN + slh::SK_LEN));
    secret.extend_from_slice(&*Zeroizing::new(ms.into_bytes()));
    secret.extend_from_slice(&*Zeroizing::new(ss.into_bytes()));
    write_new(&dir.join("key.sec"), &secret)?;
    write_new(
        &dir.join("key.pub"),
        &[mp.into_bytes().as_slice(), sp.into_bytes().as_slice()].concat(),
    )?;
    File::open(dir)?.sync_all()?;
    Ok(())
}
fn sign(dir: &Path, msg: &Path, out: &Path) -> Result<()> {
    let mut m = read(msg, MSG)?;
    validate(&m)?;
    let path = dir.join("key.sec");
    ensure!(
        fs::metadata(&path)?.permissions().mode() & 0o077 == 0,
        "private key permissions"
    );
    let k = Zeroizing::new(read(&path, ml::SK_LEN + slh::SK_LEN)?);
    let a = ml::PrivateKey::try_from_bytes(k[..ml::SK_LEN].try_into()?).map_err(|e| anyhow!(e))?;
    let b = slh::PrivateKey::try_from_bytes(k[ml::SK_LEN..].try_into()?).map_err(|e| anyhow!(e))?;
    let ma = a.try_sign(&m, DOMAIN).map_err(|e| anyhow!(e))?;
    let sb = b.try_sign(&m, DOMAIN, true).map_err(|e| anyhow!(e))?;
    m.extend(ma);
    m.extend(sb);
    write_new(out, &m)
}
fn verify(pk: &Path, vote: &Path) -> Result<()> {
    let k = read(pk, ml::PK_LEN + slh::PK_LEN)?;
    let v = read(vote, MSG + ml::SIG_LEN + slh::SIG_LEN)?;
    let (m, s) = v.split_at(MSG);
    validate(m)?;
    let a = ml::PublicKey::try_from_bytes(k[..ml::PK_LEN].try_into()?).map_err(|e| anyhow!(e))?;
    let b = slh::PublicKey::try_from_bytes(k[ml::PK_LEN..].try_into()?).map_err(|e| anyhow!(e))?;
    ensure!(
        a.verify(m, s[..ml::SIG_LEN].try_into()?, DOMAIN),
        "ML signature failed"
    );
    ensure!(
        b.verify(m, s[ml::SIG_LEN..].try_into()?, DOMAIN),
        "SLH signature failed"
    );
    Ok(())
}
fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let a: Vec<_> = args.iter().map(String::as_str).collect();
    match a.as_slice() {
        ["keygen", dir] => keygen(Path::new(dir)),
        ["sign", dir, msg, out] => sign(Path::new(dir), Path::new(msg), Path::new(out)),
        ["verify", pk, vote] => verify(Path::new(pk), Path::new(vote)),
        ["enroll", old, msg, out] => {
            let m = read(Path::new(msg), ENROLL.len() + 32 + 32 + 8 + 1)?;
            ensure!(
                m.starts_with(ENROLL) && m[m.len() - 1] < 4,
                "invalid enrollment statement"
            );
            let k = Keys::import(&Zeroizing::new(read(Path::new(old), 4033)?))?;
            let sig = k.sign(&m, ENROLL)?;
            write_new(Path::new(out), sig.parts().0)
        }
        _ => bail!("expected keygen, sign, verify or enroll"),
    }
}

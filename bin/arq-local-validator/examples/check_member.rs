//! Read-only credential preflight in a member's restricted service namespace.
use anyhow::{Result, ensure};
use arq_crypto::Keys;
use arq_types::{Policy, Reader};
use std::{fs, path::Path};
use zeroize::Zeroizing;
fn main() -> Result<()> {
    let i: usize = std::env::args().nth(1).unwrap().parse()?;
    ensure!(i < 12);
    let root = Path::new("/opt/arq-epoch12");
    let voting = fs::read(root.join("voting.bin"))?;
    let strong = fs::read(root.join("category.bin"))?;
    let mut reader = Reader(&voting[i * 1953..(i + 1) * 1953]);
    let public = Policy::read(&mut reader)?;
    reader.finish()?;
    let raw = Zeroizing::new(fs::read(format!("val-{i}/vote.arqkey"))?);
    ensure!(
        Keys::import(&raw)?.policy() == public,
        "wrong voting credential"
    );
    let dir = std::env::var_os("CREDENTIALS_DIRECTORY").unwrap();
    let secret = Zeroizing::new(fs::read(Path::new(&dir).join("arq-cat5.key"))?);
    let n = arq_cat5::SEAT_PK_LEN;
    arq_cat5::check_local_pair(&secret, &strong[i * n..(i + 1) * n])?;
    println!("seat={i} credentials=matched");
    Ok(())
}

use anyhow::{Context, Result, ensure};
use arq_burn_verifier::verify_commit;
use std::{fs::File, io::Read};

fn main() -> Result<()> {
    let path = std::env::args_os()
        .nth(1)
        .context("pass the path of the ARQ commit archive")?;
    let mut bytes = vec![];
    File::open(path)?.take(220_001).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= 220_000, "oversize archive");
    let (_, statement) = verify_commit(&bytes)?;
    println!("Verified both quorums at ARQ height {}", statement.height);
    Ok(())
}

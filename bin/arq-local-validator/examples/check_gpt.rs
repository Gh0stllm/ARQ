//! Run a fixed public test vector using the same integer execution code as the ledger.
use anyhow::{Result, ensure};
use arq_types::hash;
const SHA3: &str = "2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1";
#[path = "../../../crates/state/src/gpt2/model.rs"]
mod model;
fn main() -> Result<()> {
    let file = std::env::args().nth(1).unwrap();
    let out = model::run(std::path::Path::new(&file), &[464, 2068], 4)?;
    println!("{}", hex::encode(hash(&[&out])));
    Ok(())
}

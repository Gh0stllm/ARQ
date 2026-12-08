//! Read an Ethereum assertion receipt and corresponding Robinhood headers from stdin.
//! Supply the independently authenticated Ethereum receipts root on the command line.
use alloy_primitives::{B256, Bytes};
use anyhow::{Context, Result, ensure};
use arq_bridge_native::rollup::{confirmed_head, receipts_root};
use serde::Deserialize;
use std::io::{self, Read};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    transaction_index: u64,
    log_index: usize,
    receipt: String,
    nodes: Vec<String>,
    headers: Vec<String>,
}
fn bytes(hexes: &[String]) -> Result<Vec<Bytes>> {
    Ok(hexes.iter().map(|h| h.parse()).collect::<Result<_, _>>()?)
}
fn main() -> Result<()> {
    let root: B256 = std::env::args()
        .nth(1)
        .context("missing Ethereum receipts root")?
        .parse()?;
    let mut json = Vec::new();
    io::stdin().take(16_000_001).read_to_end(&mut json)?;
    ensure!(json.len() <= 16_000_000, "oversize input");
    let i: Input = serde_json::from_slice(&json)?;
    let head = confirmed_head(
        root,
        i.transaction_index,
        i.log_index,
        &i.receipt.parse::<Bytes>()?,
        &bytes(&i.nodes)?,
    )?;
    let root = receipts_root(head, &bytes(&i.headers)?)?;
    println!(
        "{}",
        serde_json::json!({"confirmed_head":head.to_string(),"robinhood_receipts_root":root.to_string()})
    );
    Ok(())
}

//! Inspect receipt membership. Pass a separately authenticated root and escrow
//! on the command line and JSON receipt data on stdin. No minting or RPC access.
use alloy_primitives::{Address, B256, Bytes};
use anyhow::{Context, Result, ensure};
use arq_bridge_native::deposit::check_membership;
use serde::Deserialize;
use std::io::{self, Read};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Proof {
    transaction_index: u64,
    log_index: usize,
    receipt: String,
    nodes: Vec<String>,
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    ensure!(args.len() == 2, "expected receipts root and escrow address");
    let root: B256 = args[0].parse()?;
    let escrow: Address = args[1].parse()?;
    let mut json = Vec::new();
    io::stdin().take(7_000_001).read_to_end(&mut json)?;
    ensure!(json.len() <= 7_000_000, "oversize input");
    let proof: Proof = serde_json::from_slice(&json)?;
    let nodes = proof
        .nodes
        .iter()
        .map(|node| node.parse())
        .collect::<Result<Vec<Bytes>, _>>()?;
    let receipt: Bytes = proof.receipt.parse().context("invalid receipt hex")?;
    let deposit = check_membership(
        root,
        escrow,
        proof.transaction_index,
        proof.log_index,
        &receipt,
        &nodes,
    )?;
    println!(
        "{}",
        serde_json::json!({
            "id": deposit.id.to_string(), "payer": deposit.payer.to_string(),
            "recipient": B256::from(deposit.recipient).to_string(), "units": deposit.units.to_string()
        })
    );
    Ok(())
}

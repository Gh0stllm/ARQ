use alloy_primitives::{B256, Bytes};
use anyhow::Result;
use arq_bridge_native::rollup::{confirmed_head, receipts_root};
use serde::Deserialize;
#[derive(Deserialize)]
struct Data {
    ethereum_receipts_root: String,
    robinhood_head: String,
    robinhood_parent_receipts_root: String,
    proof: Proof,
}
#[derive(Deserialize)]
struct Proof {
    transaction_index: u64,
    log_index: usize,
    receipt: String,
    nodes: Vec<String>,
    headers: Vec<String>,
}
fn bytes(xs: &[String]) -> Result<Vec<Bytes>> {
    Ok(xs.iter().map(|x| x.parse()).collect::<Result<_, _>>()?)
}
#[test]
fn ethereum_confirmation_binds_robinhood_receipt_roots() -> Result<()> {
    let data: Data = serde_json::from_str(include_str!("fixtures/confirmed-assertion.json"))?;
    let p = data.proof;
    let root = data.ethereum_receipts_root.parse()?;
    let receipt = p.receipt.parse::<Bytes>()?;
    let nodes = bytes(&p.nodes)?;
    let headers = bytes(&p.headers)?;
    let verify = |root, index| confirmed_head(root, p.transaction_index, index, &receipt, &nodes);
    let head = verify(root, p.log_index)?;
    assert_eq!(head, data.robinhood_head.parse::<B256>()?);
    assert_eq!(
        receipts_root(head, &headers)?,
        data.robinhood_parent_receipts_root.parse::<B256>()?
    );
    assert!(verify(B256::ZERO, p.log_index).is_err());
    assert!(verify(root, p.log_index + 1).is_err());
    assert!(receipts_root(head, &headers[1..]).is_err());
    Ok(())
}

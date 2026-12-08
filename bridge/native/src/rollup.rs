//! Bind a Robinhood header to a confirmed rollup assertion emitted on Ethereum.
//! The L1 receipts root must already be authenticated by Ethereum finality.
use crate::deposit::proven_log;
use alloy_primitives::{Address, B256, Bytes, address, keccak256};
use alloy_rlp::Header;
use anyhow::{Result, ensure};

// Robinhood's chain 4663 node configuration on Ethereum mainnet (chain 1).
pub const ETHEREUM_ROLLUP: Address = address!("23A19d23e89166adedbDcB432518AB01e4272D94");

pub fn confirmed_head(
    ethereum_receipts_root: B256,
    tx_index: u64,
    log_index: usize,
    receipt: &[u8],
    proof: &[Bytes],
) -> Result<B256> {
    let (mut topics, mut log) = proven_log(
        ethereum_receipts_root,
        ETHEREUM_ROLLUP,
        b"AssertionConfirmed(bytes32,bytes32,bytes32)",
        tx_index,
        log_index,
        receipt,
        proof,
    )?;
    let assertion = Header::decode_bytes(&mut topics, false)?;
    ensure!(
        assertion.len() == 32 && topics.is_empty(),
        "invalid confirmation topics"
    );
    let data = Header::decode_bytes(&mut log, false)?;
    ensure!(
        log.is_empty() && data.len() == 64,
        "invalid confirmation data"
    );
    let head = B256::from_slice(&data[..32]);
    ensure!(head != B256::ZERO, "empty rollup head");
    Ok(head)
}

/// Follow canonical parent hashes from the confirmed block down to the deposit
/// block. The last header's receipts root can then authenticate a deposit.
pub fn receipts_root(confirmed_head: B256, descending_headers: &[Bytes]) -> Result<B256> {
    ensure!(
        !descending_headers.is_empty() && descending_headers.len() <= 65536,
        "invalid number of headers"
    );
    let mut expected = confirmed_head;
    let mut receipts = B256::ZERO;
    for wire in descending_headers {
        ensure!(
            wire.len() <= 4096 && keccak256(wire) == expected,
            "wrong Robinhood block header"
        );
        let mut raw = wire.as_ref();
        let mut fields = Header::decode_bytes(&mut raw, true)?;
        ensure!(raw.is_empty(), "trailing header bytes");
        expected = B256::from(<[u8; 32]>::try_from(Header::decode_bytes(
            &mut fields,
            false,
        )?)?);
        // ommersHash, beneficiary, stateRoot, transactionsRoot
        for len in [32, 20, 32, 32] {
            ensure!(
                Header::decode_bytes(&mut fields, false)?.len() == len,
                "invalid header fields"
            );
        }
        receipts = B256::from(<[u8; 32]>::try_from(Header::decode_bytes(
            &mut fields,
            false,
        )?)?);
        ensure!(receipts != B256::ZERO, "empty receipts root");
    }
    Ok(receipts)
}

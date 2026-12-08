use alloy_primitives::{Address, B256, Bytes, U256, keccak256};
use alloy_rlp::{Decodable, Header};
use alloy_trie::{Nibbles, proof::verify_proof};
use anyhow::{Result, ensure};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Deposit {
    pub id: B256,
    pub payer: Address,
    pub recipient: [u8; 32],
    pub units: u128,
}

pub const ROBINHOOD: u64 = 4663;
const SCALE: u64 = 1_000_000_000;
const EVENT: &[u8] = b"Deposited(uint256,address,bytes32,uint256,uint128)";

/// Checks the receipt against the caller's expected root. The proof carries no
/// authority to choose that root or the escrow. The target log index is receipt-local.
pub fn check_membership(
    root: B256,
    lockbox: Address,
    tx_index: u64,
    log_index: usize,
    encoded: &[u8],
    nodes: &[Bytes],
) -> Result<Deposit> {
    let (mut topics, mut log) =
        proven_log(root, lockbox, EVENT, tx_index, log_index, encoded, nodes)?;
    let nonce: [u8; 32] = Header::decode_bytes(&mut topics, false)?.try_into()?;
    let payer_word: [u8; 32] = Header::decode_bytes(&mut topics, false)?.try_into()?;
    let recipient: [u8; 32] = Header::decode_bytes(&mut topics, false)?.try_into()?;
    ensure!(
        topics.is_empty()
            && nonce != [0; 32]
            && payer_word[..12] == [0; 12]
            && recipient != [0; 32],
        "invalid indexed fields"
    );
    let payer = Address::from_slice(&payer_word[12..]);
    let data = Header::decode_bytes(&mut log, false)?;
    ensure!(
        log.is_empty() && data.len() == 64 && data[32..48] == [0; 16] && payer != Address::ZERO,
        "malformed deposit"
    );
    let units = u128::from_be_bytes(data[48..].try_into()?);
    ensure!(
        units > 0 && U256::from_be_slice(&data[..32]) == U256::from(units) * U256::from(SCALE),
        "deposit precision mismatch"
    );
    let id = keccak256(
        [
            b"GH0ST_RH_DEPOSIT_V1".as_slice(),
            &ROBINHOOD.to_be_bytes(),
            lockbox.as_slice(),
            &nonce,
        ]
        .concat(),
    );
    Ok(Deposit {
        id,
        payer,
        recipient,
        units,
    })
}

// Authentication of the receipts root is a separate consensus step.
pub(crate) fn proven_log<'a>(
    root: B256,
    emitter: Address,
    event: &[u8],
    tx_index: u64,
    log_index: usize,
    encoded: &'a [u8],
    nodes: &[Bytes],
) -> Result<(&'a [u8], &'a [u8])> {
    ensure!(
        emitter != Address::ZERO && root != B256::ZERO,
        "missing trust parameters"
    );
    ensure!(
        !encoded.is_empty()
            && encoded.len() <= 1_048_576
            && (1..=64).contains(&nodes.len())
            && nodes
                .iter()
                .try_fold(0usize, |a, n| a.checked_add(n.len()))
                .is_some_and(|n| n <= 2_097_152),
        "receipt proof outside resource limits"
    );
    let path = Nibbles::unpack(alloy_rlp::encode(tx_index));
    verify_proof(root, path, Some(encoded.to_vec()), nodes)?;
    let mut raw = match encoded[0] {
        1..=4 => &encoded[1..],
        0xc0..=0xff => encoded,
        _ => anyhow::bail!("unsupported receipt envelope"),
    };
    let mut receipt = Header::decode_bytes(&mut raw, true)?;
    ensure!(
        raw.is_empty() && u8::decode(&mut receipt)? == 1,
        "receipt did not succeed"
    );
    let _gas = u64::decode(&mut receipt)?;
    ensure!(
        Header::decode_bytes(&mut receipt, false)?.len() == 256,
        "invalid log bloom"
    );
    let mut logs = Header::decode_bytes(&mut receipt, true)?;
    ensure!(receipt.is_empty(), "trailing receipt fields");
    for _ in 0..log_index {
        Header::decode_bytes(&mut logs, true)?;
    }
    let mut log = Header::decode_bytes(&mut logs, true)?;
    ensure!(
        Header::decode_bytes(&mut log, false)? == emitter.as_slice(),
        "wrong emitter"
    );
    let mut topics = Header::decode_bytes(&mut log, true)?;
    let signature = Header::decode_bytes(&mut topics, false)?;
    ensure!(
        signature == keccak256(event).as_slice(),
        "wrong log signature"
    );
    Ok((topics, log))
}

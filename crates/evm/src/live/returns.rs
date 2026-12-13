//! An EVM signature commits to one specific native burn. The short-lived
//! ML-DSA key can never spend by itself. Pending bytes live in the quorum root.
use super::*;
use arq_types::{Action, Envelope, Policy, Scheme, TX_DOMAIN};
use base64::prelude::*;

pub const BURN_GAS: u64 = 5981;
pub(super) const CALL_GAS: u64 = 21000 + 16 * 7248;
const ESCROW: &str = "da369b5a2109441e9d74d9e909c65d0a661ee609";

fn unpack(payload: &str) -> Result<(Policy, Vec<u8>)> {
    ensure!(payload.len() == 7244, "return length");
    let raw = BASE64_STANDARD.decode(payload)?;
    ensure!(
        raw.len() == 5433 && BASE64_STANDARD.encode(&raw) == payload,
        "noncanonical return"
    );
    Ok((
        Policy::new(Scheme::Ml, raw[..1952].to_vec())?,
        raw[1952..].to_vec(),
    ))
}
pub(super) fn wire(payload: &str) -> Result<Vec<u8>> {
    Ok(unpack(payload)?.1)
}

pub(super) fn verify(chain: Id, payload: &str) -> Result<(Envelope, u128)> {
    let (key, wire) = unpack(payload)?;
    let e = Envelope::decode(&wire)?;
    let t = &e.tx;
    let Action::WrappedBurn {
        escrow,
        recipient,
        units,
    } = t.action
    else {
        return Err(anyhow!("expected wrapped burn"));
    };
    ensure!(
        t.chain == chain && hex::encode(escrow) == ESCROW && recipient != [0; 20] && units > 0,
        "wrong route"
    );
    ensure!(
        t.sender.starts_with(PREFIX) && t.sender[12..] == recipient,
        "wrong return account"
    );
    ensure!(
        t.policy_version == 0
            && t.expiry == u64::MAX
            && t.max_fee_per_gas == 1
            && t.gas_limit == BURN_GAS,
        "wrong burn terms"
    );
    arq_crypto::verify(&key, &t.signing_input()?, TX_DOMAIN, &e.auth)?;
    Ok((e, units))
}

pub(super) fn authorize(chain: Id, tx: &TxEnv) -> Result<String> {
    ensure!(
        tx.gas_limit == CALL_GAS && tx.access_list.is_empty(),
        "wrong return gas"
    );
    let payload = std::str::from_utf8(
        tx.data
            .strip_prefix(b"ARQ1")
            .context("missing return header")?,
    )?;
    let (e, units) = verify(chain, payload)?;
    ensure!(
        Some(e.tx.nonce) == tx.nonce && &e.tx.sender[12..] == tx.caller.as_slice(),
        "wrong owner or nonce"
    );
    let cost = units
        .checked_add(BURN_GAS.into())
        .context("amount overflow")?;
    ensure!(
        tx.value == U256::from(cost) * U256::from(FEE),
        "wrong return value"
    );
    Ok(payload.to_owned())
}

pub fn consume_return(old: &[u8], chain: Id, bytes: &[u8]) -> Result<(Vec<u8>, Id, u128)> {
    let mut view: View = serde_json::from_slice(old)?;
    let payload = view.pending_return.take().context("no authorized return")?;
    let (e, units) = verify(chain, &payload)?;
    ensure!(bytes == e.encode()?, "unauthorized burn");
    let mut buffer = [0; 32];
    buffer[..12].copy_from_slice(PREFIX);
    buffer[12..].copy_from_slice(address(RETURN)?.as_slice());
    Ok((serde_json::to_vec(&view)?, buffer, units))
}

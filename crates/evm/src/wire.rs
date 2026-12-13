use super::*;
use fips204::{
    ml_dsa_87 as ml,
    traits::{SerDes as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_256s as slh,
    traits::{SerDes as _, Verifier as _},
};
use k256::ecdsa::{RecoveryId, Signature, VerifyingKey};
use revm::primitives::{AccessListItem, keccak256};
use rlp::{Rlp, RlpStream};

const DOMAIN: &[u8] = b"ARQ_EVM_APPROVAL_V1";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Signed {
    pub raw: String,
    #[serde(default)]
    pub proof: Option<String>,
}
pub fn authorize(
    chain: Id,
    account: Address,
    tx: B256,
    key: Option<&String>,
    proof: Option<&str>,
) -> Result<()> {
    let Some(key) = key else {
        ensure!(proof.is_none(), "unexpected approval");
        return Ok(());
    };
    let raw = data(proof.context("protected account requires both signatures")?)?;
    let key = data(key)?;
    ensure!(
        key.len() == ml::PK_LEN + slh::PK_LEN && raw.len() == ml::SIG_LEN + slh::SIG_LEN,
        "approval length"
    );
    let m = hash(&[DOMAIN, &chain, account.as_slice(), tx.as_slice()]);
    let a = ml::PublicKey::try_from_bytes(key[..ml::PK_LEN].try_into()?).map_err(|e| anyhow!(e))?;
    let b =
        slh::PublicKey::try_from_bytes(key[ml::PK_LEN..].try_into()?).map_err(|e| anyhow!(e))?;
    ensure!(
        a.verify(&m, raw[..ml::SIG_LEN].try_into()?, DOMAIN),
        "ML-DSA-87 approval failed"
    );
    ensure!(
        b.verify(&m, raw[ml::SIG_LEN..].try_into()?, DOMAIN),
        "SLH-DSA-SHAKE-256s approval failed"
    );
    Ok(())
}
fn bytes<'a>(r: &Rlp<'a>, i: usize) -> Result<&'a [u8]> {
    let item = r.at(i)?;
    ensure!(item.is_data(), "expected bytes");
    Ok(item.data()?)
}
fn uint(r: &Rlp, i: usize) -> Result<U256> {
    let v = bytes(r, i)?;
    ensure!(
        v.len() <= 32 && v.first() != Some(&0),
        "noncanonical number"
    );
    Ok(U256::from_be_slice(v))
}
fn small(r: &Rlp, i: usize) -> Result<u64> {
    uint(r, i)?
        .try_into()
        .map_err(|_| anyhow!("integer overflow"))
}
fn put(out: &mut RlpStream, v: U256) {
    let b = v.to_be_bytes::<32>();
    out.append(&&b[b.iter().take_while(|x| **x == 0).count()..]);
}
fn access(r: &Rlp, out: &mut RlpStream) -> Result<Vec<AccessListItem>> {
    let n = r.item_count()?;
    ensure!(n <= 1024, "too many addresses");
    out.begin_list(n);
    let mut list = vec![];
    for i in 0..n {
        let entry = r.at(i)?;
        let account = bytes(&entry, 0)?;
        ensure!(
            entry.item_count()? == 2 && account.len() == 20,
            "access list"
        );
        let keys = entry.at(1)?;
        let count = keys.item_count()?;
        ensure!(count <= 1024, "too many storage keys");
        out.begin_list(2).append(&account).begin_list(count);
        let mut storage_keys = vec![];
        for j in 0..count {
            let v = bytes(&keys, j)?;
            ensure!(v.len() == 32, "storage key");
            out.append(&v);
            storage_keys.push(B256::from_slice(v));
        }
        list.push(AccessListItem {
            address: Address::from_slice(account),
            storage_keys,
        });
    }
    Ok(list)
}

/// Decode only replay-protected legacy and type 2 transactions. Re-encode every
/// field before recovery to reject nonminimal RLP and trailing elements.
pub fn decode(input: &str) -> Result<(TxEnv, B256)> {
    decode_for(input, CHAIN_ID)
}
pub fn decode_for(input: &str, network: u64) -> Result<(TxEnv, B256)> {
    let raw = data(input)?;
    ensure!(!raw.is_empty() && raw.len() <= 131072, "transaction length");
    let typed = raw[0] == 2;
    let r = Rlp::new(&raw[typed as usize..]);
    let fields = if typed { 9 } else { 6 };
    ensure!(r.item_count()? == fields + 3, "transaction type or length");
    let mut out = RlpStream::new_list(fields + 3);
    let nonce = small(&r, typed as usize)?;
    let priority = if typed { Some(uint(&r, 2)?) } else { None };
    let price = uint(&r, if typed { 3 } else { 1 })?;
    let to_idx = if typed { 5 } else { 3 };
    let gas_limit = small(&r, to_idx - 1)?;
    let to = bytes(&r, to_idx)?;
    ensure!(to.len() == 20 || to.is_empty(), "recipient length");
    let value = uint(&r, to_idx + 1)?;
    let payload = bytes(&r, to_idx + 2)?;
    let v = small(&r, fields)?;
    let parity = if typed {
        ensure!(small(&r, 0)? == network, "wrong chain");
        out.append(&network);
        v
    } else {
        v.checked_sub(2 * network + 35).context("wrong chain")?
    };
    ensure!(parity < 2, "invalid parity or chain");
    out.append(&nonce);
    if let Some(p) = priority {
        put(&mut out, p)
    }
    put(&mut out, price);
    out.append(&gas_limit).append(&to);
    put(&mut out, value);
    out.append(&payload);
    let access_list = if typed {
        access(&r.at(8)?, &mut out)?
    } else {
        vec![]
    };
    let a = uint(&r, fields + 1)?;
    let b = uint(&r, fields + 2)?;
    out.append(&v);
    put(&mut out, a);
    put(&mut out, b);
    ensure!(out.out().as_ref() == r.as_raw(), "noncanonical RLP");
    let mut unsigned = RlpStream::new_list(9);
    for i in 0..fields {
        unsigned.append_raw(r.at(i)?.as_raw(), 1);
    }
    if !typed {
        unsigned
            .append(&network)
            .append_empty_data()
            .append_empty_data();
    }
    let mut digest = Vec::new();
    if typed {
        digest.push(2)
    }
    digest.extend(unsigned.out());
    let signature = Signature::from_scalars(a.to_be_bytes::<32>(), b.to_be_bytes::<32>())
        .map_err(|_| anyhow!("invalid signature"))?;
    ensure!(signature.normalize_s().is_none(), "high s");
    let key = VerifyingKey::recover_from_prehash(
        keccak256(digest).as_slice(),
        &signature,
        RecoveryId::new(parity == 1, false),
    )
    .map_err(|_| anyhow!("sender recovery"))?;
    let caller =
        Address::from_slice(&keccak256(&key.to_encoded_point(false).as_bytes()[1..])[12..]);
    let tx = TxEnv {
        caller,
        nonce: Some(nonce),
        chain_id: Some(network),
        gas_limit,
        gas_price: price,
        gas_priority_fee: priority,
        transact_to: if to.is_empty() {
            TxKind::Create
        } else {
            TxKind::Call(Address::from_slice(to))
        },
        value,
        data: payload.to_vec().into(),
        access_list,
        ..Default::default()
    };
    Ok((tx, keccak256(raw)))
}

//! One-purpose EIP-712 return, never a general contract call or token allowance.
//! Layout: 0x7e || last block (BE u64) || ARQ1 call || r || s || v (27 or 28).
use super::*;
use k256::ecdsa::{RecoveryId, Signature, VerifyingKey};
use revm::primitives::keccak256;

pub(super) const START_HEIGHT: u64 = 57_033;
const DOMAIN: &[u8] =
    b"EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)";
const TYPE: &[u8] = b"ReturnToRobinhood(address recipient,string receiveGH0ST,string debitWGH0ST,string feeWGH0ST,uint256 gasLimit,uint256 gasPriceWei,uint256 nonce,uint256 validThroughBlock,uint256 destinationChainId,bytes32 callHash)";

fn decimal(n: u128) -> String {
    format!("{}.{:09}", n / 1_000_000_000, n % 1_000_000_000)
}

fn num(n: u64) -> B256 {
    U256::from(n).to_be_bytes::<32>().into()
}

pub(super) fn decode(raw: &[u8], chain: Id, height: u64, route: ReturnRoute) -> Result<(TxEnv, B256)> {
    ensure!(
        height >= START_HEIGHT && raw.len() == 7322 && raw[0] == 0x7e,
        "return format"
    );
    let end = u64::from_be_bytes(raw[1..9].try_into()?);
    ensure!(
        (height..=height.saturating_add(60)).contains(&end),
        "return deadline"
    );
    let call = &raw[9..7257];
    let payload = std::str::from_utf8(call.strip_prefix(b"ARQ1").context("return header")?)?;
    let (env, amount) = returns::verify(chain, payload, route)?;
    let nonce = env.tx.nonce;
    let recipient = Address::from_slice(&env.tx.sender[12..]);
    let gateway = address(RETURN)?;
    let fees = returns::CALL_GAS + BURN_GAS;
    let debit = amount.checked_add(fees.into()).context("return overflow")?;
    let domain = keccak256(
        [
            keccak256(DOMAIN),
            keccak256(b"ARQ GH0ST Return"),
            keccak256(b"1"),
            num(NETWORK),
            gateway.into_word(),
        ]
        .concat(),
    );
    let message = keccak256(
        [
            keccak256(TYPE),
            recipient.into_word(),
            keccak256(decimal(amount)),
            keccak256(decimal(debit)),
            keccak256(decimal(fees.into())),
            num(returns::CALL_GAS),
            num(FEE),
            num(nonce),
            num(end),
            num(4663),
            keccak256(call),
        ]
        .concat(),
    );
    let digest = keccak256(
        [
            b"\x19\x01".as_slice(),
            domain.as_slice(),
            message.as_slice(),
        ]
        .concat(),
    );
    let sig = Signature::from_slice(&raw[7257..7321]).map_err(|_| anyhow!("return signature"))?;
    ensure!(
        sig.normalize_s().is_none() && matches!(raw[7321], 27 | 28),
        "noncanonical return signature"
    );
    let key = VerifyingKey::recover_from_prehash(
        digest.as_slice(),
        &sig,
        RecoveryId::new(raw[7321] == 28, false),
    )
    .map_err(|_| anyhow!("invalid return signature"))?;
    ensure!(
        recipient.as_slice() == &keccak256(&key.to_encoded_point(false).as_bytes()[1..])[12..],
        "wrong return signer"
    );
    let tx = TxEnv {
        caller: recipient,
        nonce: Some(nonce),
        chain_id: Some(NETWORK),
        gas_limit: returns::CALL_GAS,
        gas_price: U256::from(FEE),
        transact_to: TxKind::Call(gateway),
        value: U256::from(debit - u128::from(returns::CALL_GAS)) * U256::from(FEE),
        data: call.to_vec().into(),
        ..Default::default()
    };
    Ok((tx, keccak256(raw)))
}

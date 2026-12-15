//! Deterministic EVM execution. Only live.rs accepts ledger-backed balances.
pub mod live;
use anyhow::{Context, Result, anyhow, ensure};
use arq_types::{Id, hash};
use revm::{
    Evm, InMemoryDB,
    primitives::{
        AccountInfo, Address, B256, Bytecode, ExecutionResult, SpecId, TxEnv, TxKind, U256,
    },
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
mod wire;

pub const CHAIN_ID: u64 = 0x41525105;
pub const TAG: &[u8] = b"ARQ_EVM_BATCH_V1";
// Only the expressly configured stress build permits 10,000 plain transfers.
const GAS_LIMIT: u64 = if option_env!("ARQ_EVM_PEAK_TRIAL").is_some() {
    210_000_000
} else {
    60_000_000
};
const FEE: u64 = 1_000_000_000; // one native wGH0ST base unit per gas, in 18-digit EVM units
const FUND: u128 = 1_000_000_000_000_000_000_000;
const COLLECTOR: &str = "0x41525105000000000000000000000000000000fe";

fn data(s: &str) -> Result<Vec<u8>> {
    Ok(hex::decode(
        s.strip_prefix("0x").context("missing hex prefix")?,
    )?)
}
fn hx(v: impl AsRef<[u8]>) -> String {
    format!("0x{}", hex::encode(v))
}
fn address(s: &str) -> Result<Address> {
    let raw = data(s)?;
    ensure!(raw.len() == 20, "address length");
    Ok(Address::from_slice(&raw))
}
#[derive(Serialize, Deserialize, Default)]
struct Account {
    balance: String,
    nonce: u64,
    code: String,
    slots: BTreeMap<String, String>,
}
#[derive(Serialize, Deserialize, Default)]
struct View {
    accounts: BTreeMap<String, Account>,
    policies: BTreeMap<String, String>,
    history: BTreeMap<u64, String>,
    receipts: Vec<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pending_return: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Funding {
    chain: String,
    standard: String,
    protected: String,
    public_key: String,
}

impl View {
    fn db(&self) -> Result<InMemoryDB> {
        let mut db = InMemoryDB::default();
        for (id, a) in &self.accounts {
            let addr = address(id)?;
            let code = Bytecode::new_legacy(data(&a.code)?.into());
            db.insert_account_info(
                addr,
                AccountInfo::new(a.balance.parse()?, a.nonce, code.hash_slow(), code),
            );
            for (k, v) in &a.slots {
                db.insert_account_storage(addr, k.parse()?, v.parse()?)?;
            }
        }
        for (&h, root) in &self.history {
            db.block_hashes.insert(U256::from(h), root.parse()?);
        }
        Ok(db)
    }
    fn store(&mut self, db: InMemoryDB) -> Result<()> {
        self.store_balanced(db, U256::from(2 * FUND))
    }
    fn store_balanced(&mut self, db: InMemoryDB, expected: U256) -> Result<()> {
        self.accounts.clear();
        let mut total = U256::ZERO;
        for (id, account) in db.accounts {
            let Some(info) = account.info() else { continue };
            if info.is_empty() {
                continue;
            }
            total = total.checked_add(info.balance).context("supply overflow")?;
            let code = db
                .contracts
                .get(&info.code_hash)
                .context("missing bytecode")?;
            let slots = account
                .storage
                .into_iter()
                .filter(|(_, v)| !v.is_zero())
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect();
            self.accounts.insert(
                hx(id),
                Account {
                    balance: info.balance.to_string(),
                    nonce: info.nonce,
                    code: hx(code.original_bytes()),
                    slots,
                },
            );
        }
        ensure!(total == expected, "wGH0ST conservation");
        Ok(())
    }
}
fn engine(db: &mut InMemoryDB, h: u64) -> Result<Evm<'_, (), &mut InMemoryDB>> {
    engine_for(db, h, CHAIN_ID, GAS_LIMIT, 1_800_000_000, COLLECTOR)
}
fn engine_for<'a>(
    db: &'a mut InMemoryDB,
    h: u64,
    network: u64,
    limit: u64,
    start: u64,
    beneficiary: &str,
) -> Result<Evm<'a, (), &'a mut InMemoryDB>> {
    let collector = address(beneficiary)?;
    Ok(Evm::builder()
        .with_db(db)
        .with_spec_id(SpecId::SHANGHAI)
        .modify_cfg_env(|c| c.chain_id = network)
        .modify_block_env(|b| {
            b.number = U256::from(h);
            b.timestamp = U256::from(start) + U256::from(h) * U256::from(5);
            b.coinbase = collector;
            b.basefee = U256::ZERO;
            b.gas_limit = U256::from(limit);
            b.prevrandao = Some(B256::ZERO);
        })
        .build())
}
/// A separate genesis commitment is installed only in the disposable build.
pub fn execute(
    chain: Id,
    height: u64,
    parent: Id,
    old: &[u8],
    body: &[u8],
) -> Result<(Vec<u8>, u64)> {
    let input = body.strip_prefix(TAG).context("EVM tag")?;
    ensure!(input.len() <= 8_000_000, "EVM body too large");
    let mut gas = 0u64;
    let mut view = if old.is_empty() {
        let pin = option_env!("ARQ_EVM_TRIAL_SHA3").context("unconfigured staging genesis")?;
        ensure!(
            height == 5 && hex::encode(hash(&[input])) == pin,
            "wrong funding commitment"
        );
        let f: Funding = serde_json::from_slice(input)?;
        ensure!(
            hex::encode(chain) == f.chain && data(&f.public_key)?.len() == 2656,
            "funding chain or key"
        );
        let mut state = View::default();
        for addr in [&f.standard, &f.protected] {
            ensure!(
                hx(address(addr)?) == *addr && addr != COLLECTOR,
                "noncanonical address"
            );
            ensure!(
                state
                    .accounts
                    .insert(
                        addr.clone(),
                        Account {
                            balance: FUND.to_string(),
                            code: "0x".into(),
                            ..Default::default()
                        }
                    )
                    .is_none(),
                "duplicate funding"
            );
        }
        state.policies.insert(f.protected, f.public_key);
        state
    } else {
        serde_json::from_slice(old)?
    };
    view.history.insert(height - 1, hx(parent));
    view.history.retain(|h, _| height.saturating_sub(*h) <= 256);
    view.receipts.clear();
    if !old.is_empty() {
        let entries: Vec<wire::Signed> = serde_json::from_slice(input)?;
        ensure!(entries.len() <= 10000, "transaction count");
        let mut db = view.db()?;
        let mut evm = engine(&mut db, height)?;
        for item in entries {
            let (tx, id) = wire::decode(&item.raw)?;
            let from = hx(tx.caller);
            wire::authorize(
                chain,
                tx.caller,
                id,
                view.policies.get(&from),
                item.proof.as_deref(),
            )?;
            ensure!(tx.gas_limit <= GAS_LIMIT - gas, "block gas limit");
            let paid = tx
                .gas_priority_fee
                .unwrap_or(tx.gas_price)
                .min(tx.gas_price);
            ensure!(
                paid == U256::from(FEE),
                "trial charges one nano-wGH0ST per gas"
            );
            let to = tx.transact_to.to().map(hx);
            evm.context.evm.env.tx = tx;
            let result = evm
                .transact_commit()
                .map_err(|e| anyhow!("EVM rejection: {e}"))?;
            gas += result.gas_used();
            let deployed = match &result {
                ExecutionResult::Success { output, .. } => output.address().map(hx),
                _ => None,
            };
            let logs:Vec<_>=result.logs().iter().map(|l|json!({"address":hx(l.address),"topics":l.data.topics().iter().map(hx).collect::<Vec<_>>(),"data":hx(&l.data.data)})).collect();
            view.receipts.push(json!({"transactionHash":hx(id),"from":from,"to":to,"contractAddress":deployed,"gasUsed":format!("0x{:x}",result.gas_used()),
     "cumulativeGasUsed":format!("0x{gas:x}"),"status":if result.is_success(){"0x1"}else{"0x0"},"logs":logs}));
        }
        drop(evm);
        view.store(db)?;
    }
    let next = serde_json::to_vec(&view)?;
    ensure!(next.len() <= 8_000_000, "trial state limit");
    Ok((next, gas))
}

/// Simulate only. No state changes from this call can reach a block.
pub fn simulate(state: &[u8], height: u64, request: &str) -> Result<String> {
    simulate_for(serde_json::from_slice(state)?, height, request, false)
}
fn simulate_for(view: View, height: u64, request: &str, live: bool) -> Result<String> {
    let q: Value = serde_json::from_str(request)?;
    let mut db = view.db()?;
    let mut evm = if live {
        live::machine(&mut db, height, &view)?
    } else {
        engine(&mut db, height)?
    };
    let kind = match q.get("to").and_then(Value::as_str) {
        Some(s) => TxKind::Call(address(s)?),
        None => TxKind::Create,
    };
    let caller = address(
        q["from"]
            .as_str()
            .unwrap_or("0x0000000000000000000000000000000000000000"),
    )?;
    let payload = data(q["data"].as_str().or(q["input"].as_str()).unwrap_or("0x"))?;
    let value: U256 = q["value"].as_str().unwrap_or("0").parse()?;
    evm.context.evm.env.tx = TxEnv {
        caller,
        transact_to: kind,
        data: payload.into(),
        value,
        gas_limit: if live { live::LIMIT } else { GAS_LIMIT },
        ..Default::default()
    };
    let res = evm
        .transact()
        .map_err(|e| anyhow!("simulation: {e}"))?
        .result;
    Ok(json!({"success":res.is_success(),"gas":res.gas_used(),"output":hx(res.output().cloned().unwrap_or_default())}).to_string())
}

#[cfg(test)]
mod tests;

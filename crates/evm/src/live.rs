//! One signed EVM transaction per native consensus body. The only monetary
//! state is the selected reserve ledger. Account records contain code and nonces.
use super::*;
pub(crate) mod policy;
mod returns;
mod typed;
pub use returns::{BURN_GAS, ReturnRoute, consume_return};

pub fn pending_return(old: &[u8]) -> Result<bool> {
    Ok(!old.is_empty() && serde_json::from_slice::<View>(old)?.pending_return.is_some())
}
const RETURN: &str = "0x41525101000000000000000000000000000000fc";
const RETURN_START: u64 = 54972;
pub const TAG: &[u8] = b"ARQ_EVM_LIVE_V1";
pub const PREFIX: &[u8; 12] = b"ARQ-EVM-0001";
pub const NETWORK: u64 = 0x41525101;
pub const LIMIT: u64 = 2_000_000;
const START: u64 = 1_796_864_430;
const BENEFICIARY: &str = "0x41525101000000000000000000000000000000fe";
const REGISTER: &str = "0x41525101000000000000000000000000000000fd";
const EXIT: &str = "0x41525101000000000000000000000000000000ff";
type Balances = BTreeMap<Id, u128>;
pub(super) fn machine<'a>(
    db: &'a mut InMemoryDB,
    h: u64,
    view: &View,
) -> Result<Evm<'a, (), &'a mut InMemoryDB>> {
    let mut evm = engine_for(db, h, NETWORK, LIMIT, START, BENEFICIARY)?;
    policy::install(&mut evm, h, view)?;
    Ok(evm)
}
fn overlay(old: &[u8], balances: &Balances) -> Result<(View, U256)> {
    let mut view: View = if old.is_empty() {
        View::default()
    } else {
        serde_json::from_slice(old)?
    };
    ensure!(
        view.accounts.values().all(|a| a.balance == "0"),
        "duplicate EVM balance"
    );
    let mut total = U256::ZERO;
    for (id, v) in balances.iter().filter(|(id, _)| id.starts_with(PREFIX)) {
        let amount = U256::from(*v) * U256::from(FEE);
        total = total.checked_add(amount).context("balance overflow")?;
        let a = view
            .accounts
            .entry(hx(&id[12..]))
            .or_insert_with(|| Account {
                code: "0x".into(),
                ..Default::default()
            });
        a.balance = amount.to_string();
    }
    Ok((view, total))
}
pub fn read(
    old: &[u8],
    balances: &Balances,
    height: u64,
    root: Id,
    request: Option<&str>,
) -> Result<String> {
    let (view, _) = overlay(old, balances)?;
    if let Some(q) = request {
        return simulate_for(view, height, q, true);
    }
    let pending = view
        .pending_return
        .as_deref()
        .map(returns::wire)
        .transpose()?
        .map(hex::encode);
    Ok(
        json!({"typedReturn":height>=typed::START_HEIGHT,"returnV1":height>=RETURN_START,"pendingReturn":pending,"height":height,"root":hx(root),"accounts":view.accounts,"policies":view.policies})
            .to_string(),
    )
}
pub struct Update {
    pub balances: Balances,
    pub state: Vec<u8>,
    pub gas: u64,
    pub receipt: Vec<u8>,
    pub exit: Option<Id>,
}
fn debit(view: &mut View, id: &str, amount: U256) -> Result<()> {
    let a = view.accounts.get_mut(id).context("missing beneficiary")?;
    a.balance = a
        .balance
        .parse::<U256>()?
        .checked_sub(amount)
        .context("insufficient credit")?
        .to_string();
    Ok(())
}
pub fn execute(
    chain: Id,
    height: u64,
    parent: Id,
    old: &[u8],
    body: &[u8],
    balances: &Balances,
    route: ReturnRoute,
) -> Result<Update> {
    ensure!(height > 53994 && body.len() <= 60000, "height or size");
    let input = body.strip_prefix(TAG).context("wrong EVM tag")?;
    let n = u32::from_le_bytes(input.get(..4).context("missing size")?.try_into()?) as usize;
    let (raw, proof) = input[4..]
        .split_at_checked(n)
        .context("truncated transaction")?;
    let typed_return = raw.first() == Some(&0x7e);
    let (tx, id) = if typed_return {
        typed::decode(raw, chain, height, route)?
    } else {
        wire::decode_for(&hx(raw), NETWORK)?
    };
    let from = hx(tx.caller);
    let to = tx.transact_to.to().map(hx);
    let (mut view, total) = overlay(old, balances)?;
    let fee = U256::from(FEE);
    ensure!(
        tx.gas_limit <= LIMIT
            && tx
                .gas_priority_fee
                .unwrap_or(tx.gas_price)
                .min(tx.gas_price)
                == fee,
        "expected 1 nano-wGH0ST per gas"
    );
    ensure!(tx.value % fee == U256::ZERO, "wGH0ST precision");
    let register = to.as_deref() == Some(REGISTER);
    let exit = to.as_deref() == Some(EXIT);
    if register {
        ensure!(
            tx.data.len() == 2656 && tx.value.is_zero() && !view.policies.contains_key(&from),
            "invalid policy registration"
        );
        view.policies.insert(from.clone(), hx(&tx.data));
    }
    wire::authorize(
        chain,
        tx.caller,
        id,
        view.policies.get(&from),
        (!proof.is_empty()).then(|| hx(proof)).as_deref(),
    )?;
    let returning = height >= RETURN_START && to.as_deref() == Some(RETURN);
    if height >= RETURN_START {
        ensure!(from != RETURN, "reserved bridge account");
    }
    if returning {
        ensure!(view.pending_return.is_none(), "return in progress");
        view.pending_return = Some(returns::authorize(chain, &tx, route)?);
    }
    let recipient = if exit {
        let dest: Id = tx.data.as_ref().try_into()?;
        ensure!(
            !dest.starts_with(PREFIX) && dest != [0; 32] && !tx.value.is_zero(),
            "invalid native exit"
        );
        Some(dest)
    } else {
        None
    };
    view.history.insert(height - 1, hx(parent));
    view.history.retain(|h, _| height.saturating_sub(*h) <= 256);
    let mut db = view.db()?;
    let mut evm = machine(&mut db, height, &view)?;
    let value = tx.value;
    let fields = json!({"hash":hx(id),"from":from,"to":to,"nonce":format!("0x{:x}",tx.nonce.context("nonce")?),"value":format!("0x{value:x}"),"gas":format!("0x{:x}",tx.gas_limit),"gasPrice":format!("0x{FEE:x}"),"chainId":format!("0x{NETWORK:x}"),"input":hx(&tx.data),"type":if typed_return{"0x7e"}else if raw[0]==2{"0x2"}else{"0x0"}});
    evm.context.evm.env.tx = tx;
    let result = evm
        .transact_commit()
        .map_err(|e| anyhow!("EVM rejection: {e}"))?;
    drop(evm);
    ensure!(
        !(register || exit) || result.is_success(),
        "system call failed"
    );
    let gas = result.gas_used();
    view.store_balanced(db, total)?;
    if height >= RETURN_START {
        ensure!(
            view.accounts.get(RETURN).is_none_or(|a| a.code == "0x"),
            "reserved bridge account"
        );
    }
    if returning {
        ensure!(
            result.is_success() && gas == returns::CALL_GAS,
            "return call failed"
        );
    }
    debit(&mut view, BENEFICIARY, U256::from(gas) * fee)?;
    let mut next = balances.clone();
    next.retain(|id, _| !id.starts_with(PREFIX));
    if let Some(dest) = recipient {
        debit(&mut view, EXIT, value)?;
        let amount = u128::try_from(value / fee).map_err(|_| anyhow!("exit overflow"))?;
        let v = next.entry(dest).or_default();
        *v = v.checked_add(amount).context("balance overflow")?;
    }
    for (addr, a) in &mut view.accounts {
        let v: U256 = a.balance.parse()?;
        ensure!(v % fee == U256::ZERO, "fractional nano-wGH0ST");
        if !v.is_zero() {
            let mut key = [0; 32];
            key[..12].copy_from_slice(PREFIX);
            key[12..].copy_from_slice(address(addr)?.as_slice());
            next.insert(
                key,
                (v / fee)
                    .try_into()
                    .map_err(|_| anyhow!("balance overflow"))?,
            );
        }
        a.balance = "0".into();
    }
    view.accounts
        .retain(|_, a| a.nonce != 0 || a.code != "0x" || !a.slots.is_empty());

    let deployed = match &result {
        ExecutionResult::Success { output, .. } => output.address().map(hx),
        _ => None,
    };
    let logs:Vec<_>=result.logs().iter().map(|l|json!({"address":hx(l.address),"topics":l.data.topics().iter().map(hx).collect::<Vec<_>>(),"data":hx(&l.data.data)})).collect();
    let receipt = serde_json::to_vec(
        &json!({"transaction":fields,"transactionHash":hx(id),"from":from,"to":to,
 "type":fields["type"],"contractAddress":deployed,"gasUsed":format!("0x{gas:x}"),"cumulativeGasUsed":format!("0x{gas:x}"),
 "effectiveGasPrice":format!("0x{FEE:x}"),"status":if result.is_success(){"0x1"}else{"0x0"},"logs":logs}),
    )?;
    ensure!(receipt.len() <= 240000, "receipt limit");
    // Commit the result as well as balances and bytecode to the quorum root.
    view.receipts = vec![Value::String(hx(hash(&[&receipt])))];
    let state = serde_json::to_vec(&view)?;
    ensure!(state.len() <= 8_000_000, "EVM state limit");
    Ok(Update {
        balances: next,
        state,
        gas,
        receipt,
        exit: recipient,
    })
}

use anyhow::{Context, Result, bail, ensure};
use arq_crypto::verify;
use arq_types::{Action, Envelope, Id, Policy, ROTATE_DOMAIN, Reader, Scheme, TX_DOMAIN, hash};
use std::collections::BTreeMap;
#[cfg(feature = "ai-trial")]
#[cfg_attr(feature="qwen-execution-trial",path="qwen_execution.rs")]
pub mod ai;
#[cfg(feature = "model-execution")]
mod models;
#[cfg(all(target_arch="x86_64",target_feature="avx2",feature="ai-fast-trial"))]
mod ai_dot;
mod contracts;
mod wrapped;
#[cfg(feature="evm-mainnet")]
mod live;
#[cfg(feature="evm-mainnet")]
pub mod gpt2;
pub mod deposit;
pub mod disk;
pub mod batch;
use arq_vm::{Contract, Event, Outcome, World};
pub use contracts::contract_address;

// Local test parameters. All quantities are native base units.
// Set a mainnet height only after wallet rollout and canonical gas funding.
#[cfg(not(test))]
pub const WGH0ST_GAS_ACTIVATION_HEIGHT: Option<u64> = None;
#[cfg(test)]
pub const WGH0ST_GAS_ACTIVATION_HEIGHT: Option<u64> = Some(1_000_000);

pub fn uses_wrapped_gas(chain: Id, height: u64) -> bool {
    WGH0ST_GAS_ACTIVATION_HEIGHT.is_some_and(|start|
        height >= start && hex::encode(chain) == deposit::MAINNET)
}
pub const MAX_GAS: u64 = 1_000_000;
pub const MAX_ACCOUNTS: usize = 10_000;
#[derive(Default, Clone, Debug, PartialEq, Eq)]
pub struct Account {
    pub balance: u128,
    pub nonce: u64,
    pub version: u64,
    pub policy: Option<Policy>,
    pub contract: Option<Contract>,
}
impl Account {
    fn encode(&self, out: &mut Vec<u8>) {
        out.extend(self.balance.to_le_bytes());
        out.extend(self.nonce.to_le_bytes());
        out.extend(self.version.to_le_bytes());
        if let Some(c) = &self.contract {
            out.push(2);
            contracts::encode(c, out);
            return;
        }
        match &self.policy {
            None => out.push(0),
            Some(p) => {
                out.push(1);
                p.encode(out)
            }
        }
    }
    fn read(r: &mut Reader<'_>) -> Result<Self> {
        let balance = r.u128()?;
        let nonce = r.u64()?;
        let version = r.u64()?;
        let tag = r.byte()?;
        let policy = match tag {
            0 => None,
            1 => Some(Policy::read(r)?),
            2 => None,
            _ => bail!("invalid account policy"),
        };
        ensure!(
            policy.is_some() || (nonce == 0 && version == 0),
            "unregistered account with history"
        );
        Ok(Self {
            balance,
            nonce,
            version,
            policy,
            contract: if tag == 2 {
                Some(contracts::read(r)?)
            } else {
                None
            },
        })
    }
}
#[derive(Clone)]
pub struct Ledger {
    #[cfg(feature = "ai-trial")]
    ai: Option<ai::Job>,
    #[cfg(feature = "model-execution")]
    models: Option<models::State>,
    chain: Id,
    height: u64,
    supply: u128,
    fees: u128,
    accounts: BTreeMap<Id, Account>,
    wrapped: Option<wrapped::Wrapped>,
    fast: Option<wrapped::FastReserve>,
    retired_instant: Option<wrapped::FastReserve>,
    instant: Option<wrapped::FastReserve>,
    #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
    evm: Vec<u8>,
}
#[derive(Debug, Clone)]
pub struct Receipt {
    pub height: u64,
    pub tx_id: Id,
    pub gas: u64,
    pub success: bool,
    pub root: Id,
    pub output: Vec<u8>,
    pub events: Vec<Event>,
    pub deployed: Option<Id>,
}
enum Input<'a> {
    Single(&'a Envelope),
    Batch(batch::Verified<'a>),
}
impl Ledger {
    pub fn genesis(network: Id, allocations: &[(Id, u128)]) -> Result<Self> {
        ensure!(
            !allocations.is_empty() && allocations.len() <= MAX_ACCOUNTS,
            "invalid genesis account count"
        );
        let mut accounts = BTreeMap::new();
        let mut supply = 0u128;
        for &(id, balance) in allocations {
            ensure!(
                balance > 0
                    && accounts
                        .insert(
                            id,
                            Account {
                                balance,
                                ..Account::default()
                            }
                        )
                        .is_none(),
                "zero or duplicate genesis allocation"
            );
            supply = supply
                .checked_add(balance)
                .context("genesis supply overflow")?;
        }
        let mut records = Vec::new();
        for (id, a) in &accounts {
            records.extend(id);
            records.extend(a.balance.to_le_bytes());
        }
        let chain = hash(&[b"ARQ_GENESIS_LOCAL_V1", &network, &records]);
        Ok(Self {
            chain,
            height: 0,
            #[cfg(feature = "ai-trial")]
            ai: None,
            #[cfg(feature = "model-execution")]
            models: None,
            supply,
            fees: 0,
            accounts,
            wrapped: None,
            fast: None,
            retired_instant: None,
            instant: None,
            #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
            evm: vec![],
        })
    }
    pub fn chain(&self) -> Id {
        self.chain
    }
    pub fn height(&self) -> u64 {
        self.height
    }
    pub fn fees(&self) -> u128 {
        self.fees
    }
    pub fn account(&self, id: &Id) -> Option<&Account> {
        self.accounts.get(id)
    }
    pub fn root(&self) -> Id {
        let mut level: Vec<Id> = self
            .accounts
            .iter()
            .map(|(id, a)| {
                let mut record = Vec::new();
                a.encode(&mut record);
                hash(&[b"ARQ_LEAF_V1", id, &record])
            })
            .collect();
        while level.len() > 1 {
            level = level
                .chunks(2)
                .map(|p| {
                    if p.len() == 2 {
                        hash(&[b"ARQ_BRANCH_V1", &p[0], &p[1]])
                    } else {
                        p[0]
                    }
                })
                .collect();
        }
        let native_root = hash(&[
            b"ARQ_STATE_V1",
            &self.chain,
            &self.height.to_le_bytes(),
            &self.supply.to_le_bytes(),
            &self.fees.to_le_bytes(),
            &(self.accounts.len() as u32).to_le_bytes(),
            &level[0],
        ]);
        let legacy_root = match &self.wrapped {
            None => native_root,
            Some(wrapped) => hash(&[b"ARQ_WGH0ST_STATE_V1", &native_root, &wrapped.encode()]),
        };
        let root = self.fast.as_ref().map_or(legacy_root, |fast| hash(&[b"ARQ_FAST_RESERVE_V1", &legacy_root, &fast.encode()]));
        let root = self.retired_instant.as_ref().map_or(root, |old| hash(&[deposit::INSTANT_TAG, &root, &old.encode()]));
        let root = self.instant.as_ref().map_or(root, |asset| hash(&[deposit::route_tag(asset.asset.escrow()), &root, &asset.encode()]));
        #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
        let root = if self.evm.is_empty() {
            root
        } else {
            let evm_root = hash(&[b"ARQ_EVM_STATE_V1", &root, &self.evm]);
            // The older AI experiment used an exclusive EVM root.
            #[cfg(all(feature = "ai-trial", not(feature = "qwen-execution-trial")))]
            if self.ai.is_some() { return evm_root; }
            evm_root
        };
        #[cfg(feature = "ai-trial")]
        let root = self.ai.as_ref().map_or(root, |job| job.root(root));
        #[cfg(feature = "model-execution")]
        let root = self.models.as_ref().map_or(root, |state| state.root(root));
        root
    }
    /// A consensus-only empty proposal commits to exactly one parent and next height.
    pub fn empty_body(&self) -> Result<Vec<u8>> {
        let height = self.height.checked_add(1).context("height exhausted")?;
        Ok([
            b"ARQ_EMPTY_BLOCK_V1".as_slice(),
            &self.chain,
            &height.to_le_bytes(),
            &self.root(),
        ]
        .concat())
    }
    pub fn advance_empty(&mut self, body: &[u8]) -> Result<Receipt> {
        ensure!(
            body == self.empty_body()?,
            "empty proposal does not match next height and parent"
        );
        self.height += 1;
        Ok(Receipt {
            height: self.height,
            tx_id: hash(&[body]),
            gas: 0,
            success: true,
            root: self.root(),
            output: vec![],
            events: vec![],
            deployed: None,
        })
    }
    pub fn apply(&mut self, e: &Envelope) -> Result<Receipt> {
        let height = self.height.checked_add(1).context("height exhausted")?;
        self.apply_at(Input::Single(e), height)
    }
    fn apply_at(&mut self, input: Input<'_>, height: u64) -> Result<Receipt> {
        let (e, single) = match input {
            Input::Single(e) => (e, true),
            Input::Batch(entry) => (entry.envelope(), false),
        };
        let wrapped_gas = uses_wrapped_gas(self.chain, height);
        let t = &e.tx;
        #[cfg(feature="evm-mainnet")]
        if height > 53994 && hex::encode(self.chain)==deposit::MAINNET {
            if t.sender.starts_with(arq_evm::live::PREFIX) {
                ensure!(single, "return requires its own block");
                return self.apply_return(height,&e.encode()?);
            }
        }
        let bytes = e.encode()?;
        ensure!(
            t.chain == self.chain && t.expiry >= height,
            "wrong chain or expired"
        );
        if matches!(&t.action, Action::WrappedRegister{..}|Action::WrappedTransfer{..}|Action::WrappedBurn{..}) {
            return self.apply_wrapped(e, height, &bytes);
        }
        let empty = Account::default();
        let a = match self.accounts.get(&t.sender) {
            Some(account) => account,
            None if wrapped_gas && matches!(t.action, Action::Register(_)) => {
                ensure!(self.accounts.len() < MAX_ACCOUNTS, "native account limit");
                &empty
            }
            None => bail!("sender requires prefunding"),
        };
        ensure!(
            a.nonce == t.nonce && a.version == t.policy_version,
            "stale nonce or policy version"
        );
        let p = match (&a.policy, &t.action) {
            (None, Action::Register(p)) if a.contract.is_none() && p.address() == t.sender => p,
            (Some(_), Action::Register(_)) => bail!("account already registered"),
            (Some(p), _) => p,
            _ => bail!("invalid registration"),
        };
        let work = |scheme: Scheme| scheme.size(2_000, 10_000) as u64;
        let action_cost = match &t.action {
            Action::Register(_) => 500,
            Action::Transfer(..) => 200,
            Action::Rotate(new, _) => 500 + work(new.scheme()),
            Action::Deploy { .. } => 1_000,
            Action::Call { .. } => 500,
            _ => bail!("action inactive in local ledger v1"),
        };
        let mut gas = 100 + bytes.len() as u64 + work(p.scheme()) + action_cost;
        ensure!(
            t.max_fee_per_gas >= 1 && t.gas_limit <= MAX_GAS && gas <= t.gas_limit,
            "invalid gas budget"
        );
        let reserve = (t.gas_limit as u128)
            .checked_mul(t.max_fee_per_gas)
            .context("maximum fee overflow")?;
        let mut native_reserve = reserve;
        let domain = if wrapped_gas {
            let balance = self.fast.as_ref().map_or(0, |route| route.asset.balance(&t.sender));
            ensure!(balance >= reserve, "insufficient canonical wGH0ST for maximum fee");
            native_reserve = 0;
            arq_types::WGH0ST_GAS_DOMAIN
        } else {
            ensure!(a.balance >= reserve, "cannot reserve maximum fee");
            TX_DOMAIN
        };
        if single { verify(p, &t.signing_input()?, domain, &e.auth)?; }
        if let Action::Rotate(new, proof) = &t.action {
            verify(new, &t.rotation_input(new), ROTATE_DOMAIN, proof)?;
        }
        let mut sender = a.clone();
        sender.balance -= native_reserve;
        sender.nonce = sender.nonce.checked_add(1).context("nonce exhausted")?;
        let mut success = true;
        let mut credit = None;
        let mut effects = Outcome::default();
        let mut contracts = World::new();
        let mut deployed = None;
        match &t.action {
            Action::Register(p) => sender.policy = Some(p.clone()),
            Action::Rotate(p, _) => {
                sender.version = sender
                    .version
                    .checked_add(1)
                    .context("policy version exhausted")?;
                sender.policy = Some(p.clone())
            }
            Action::Transfer(to, amount) => {
                if *amount == 0
                    || *amount > sender.balance
                    || (!self.accounts.contains_key(to) && self.accounts.len() == MAX_ACCOUNTS)
                {
                    success = false
                } else if *to != t.sender {
                    let mut recipient = self.accounts.get(to).cloned().unwrap_or_default();
                    recipient.balance = recipient
                        .balance
                        .checked_add(*amount)
                        .context("recipient overflow")?;
                    sender.balance -= *amount;
                    credit = Some((*to, recipient));
                }
            }
            Action::Deploy { .. } | Action::Call { .. } => {
                let budget = t.gas_limit - gas;
                #[cfg(feature="evm-mainnet")]
                let native = self.inference(t, budget)?;
                #[cfg(not(feature="evm-mainnet"))]
                let native = None;
                (effects, contracts, deployed) = match native {
                    Some(result) => result,
                    None => self.contract_action(t, &mut sender, budget),
                };
                gas += effects.gas;
                success = effects.success;
            }
            _ => unreachable!(),
        }
        let fee = u128::from(gas);
        if wrapped_gas {
            self.fast.as_mut().context("missing canonical wGH0ST route")?.asset.charge_fee(t.sender, fee)?;
        } else {
            sender.balance = sender.balance.checked_add(native_reserve - fee).context("refund overflow")?;
            self.fees = self.fees.checked_add(fee).context("fee overflow")?;
        }
        self.accounts.insert(t.sender, sender);
        for (id, (balance, contract)) in contracts {
            let account = self.accounts.entry(id).or_default();
            account.balance = balance;
            account.contract = Some(contract);
        }
        if let Some((id, a)) = credit {
            self.accounts.insert(id, a);
        }
        self.height = height;
        Ok(Receipt {
            height,
            // Intermediate receipts are private. Only the batch commits a root.
            tx_id: if single {hash(&[&bytes])} else {[0;32]},
            gas,
            success,
            root: if single {self.root()} else {[0;32]},
            events: effects.events,
            output: effects.output,
            deployed,
        })
    }
}

#[cfg(test)]
mod empty_block_tests {
    use super::*;
    #[test]
    fn empty_block_changes_only_height_and_rejects_stale_bodies() {
        let addr = [1; 32];
        let mut l = Ledger::genesis([9; 32], &[(addr, 123)]).unwrap();
        let body = l.empty_body().unwrap();
        let root = l.root();
        let r = l.advance_empty(&body).unwrap();
        assert_eq!(
            (
                l.height(),
                l.fees(),
                l.supply,
                l.account(&addr).unwrap().balance
            ),
            (1, 0, 123, 123)
        );
        assert_ne!(r.root, root);
        assert_eq!(r.gas, 0);
        assert!(Envelope::decode(&body).is_err());
        assert!(l.advance_empty(&body).is_err());
        let mut bad = l.empty_body().unwrap();
        *bad.last_mut().unwrap() ^= 1;
        assert!(l.advance_empty(&bad).is_err());
        assert_eq!(l.root(), r.root);
    }
}

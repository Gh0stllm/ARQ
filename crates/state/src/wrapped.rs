use super::*;

const TAG: &[u8] = b"ARQ_WGH0ST_PILOT_V1";
const PRINCIPAL: u128 = 1_000_000 * 1_000_000_000;

/// One escrow, one verified initial deposit. No operator mint action exists.
#[derive(Clone)]
pub(super) struct Wrapped {
    escrow: [u8; 20],
    destination: [u8; 20],
    deposit_id: Id,
    pub(super) supply: u128,
    pub(super) fees: u128,
    pub(super) balances: BTreeMap<Id, u128>,
}

impl Wrapped {
    pub(super) fn pilot(escrow: [u8;20], destination: [u8;20], deposit_id: Id, receiver: Id) -> Self {
        Self {escrow,destination,deposit_id,supply:PRINCIPAL,fees:0,balances:BTreeMap::from([(receiver,PRINCIPAL)])}
    }
    pub(super) fn encode(&self) -> Vec<u8> {
        let mut out = TAG.to_vec();
        out.extend(self.escrow);
        out.extend(self.destination);
        out.extend(self.deposit_id);
        out.extend(self.supply.to_le_bytes());
        out.extend(self.fees.to_le_bytes());
        out.extend((self.balances.len() as u32).to_le_bytes());
        for (id, amount) in &self.balances {
            out.extend(id);
            out.extend(amount.to_le_bytes());
        }
        out
    }

    pub(super) fn read(r: &mut Reader<'_>, fast: bool) -> Result<Self> {
        ensure!(r.take(TAG.len())? == TAG, "unknown state extension");
        let escrow = r.array()?;
        let destination = r.array()?;
        let deposit_id = r.array()?;
        ensure!(
            escrow != [0; 20] && destination != [0; 20] && deposit_id != [0; 32],
            "invalid route"
        );
        let supply = r.u128()?;
        let fees = r.u128()?;
        let n = u32::from_le_bytes(r.array()?) as usize;
        ensure!(
            n <= MAX_ACCOUNTS && (fast || supply <= PRINCIPAL),
            "invalid wrapped supply or account count"
        );
        let mut balances = BTreeMap::new();
        let mut total = fees;
        for _ in 0..n {
            let id = r.array()?;
            let units = r.u128()?;
            ensure!(
                units > 0 && balances.last_key_value().is_none_or(|(last, _)| last < &id),
                "noncanonical wrapped accounts"
            );
            total = total
                .checked_add(units)
                .context("wrapped balance overflow")?;
            balances.insert(id, units);
        }
        ensure!(total == supply, "wrapped supply mismatch");
        Ok(Self {
            escrow,
            destination,
            deposit_id,
            supply,
            fees,
            balances,
        })
    }

    pub(super) fn escrow(&self) -> [u8; 20] {self.escrow}
    pub(super) fn charge_fee(&mut self, payer: Id, fee: u128) -> Result<()> {
        let remaining = self.balance(&payer).checked_sub(fee).context("insufficient wGH0ST for actual fee")?;
        let fees = self.fees.checked_add(fee).context("wrapped fee overflow")?;
        if remaining == 0 {
            self.balances.remove(&payer);
        } else {
            self.balances.insert(payer, remaining);
        }
        self.fees = fees;
        Ok(())
    }
    pub(super) fn balance(&self, id: &Id) -> u128 {
        self.balances.get(id).copied().unwrap_or(0)
    }
}

impl Ledger {
    /// Enumerate both assets in this snapshot, including wrapped-only addresses.
    pub fn public_balances(&self) -> impl Iterator<Item = (Id, u128, u128)> + '_ {
        let mut ids = self.accounts.keys().copied().collect::<std::collections::BTreeSet<_>>();
        if let Some(asset) = self.fast.as_ref().map(|f| &f.asset).or(self.wrapped.as_ref()) {
            ids.extend(asset.balances.keys().copied());
        }
        ids.into_iter().map(|id| {
            (id, self.account(&id).map_or(0, |a| a.balance), self.wrapped_balance(&id))
        })
    }

    pub(super) fn apply_wrapped(
        &mut self,
        e: &Envelope,
        height: u64,
        bytes: &[u8],
    ) -> Result<Receipt> {
        let t = &e.tx;

        let (escrow, action_gas) = match &t.action {
            Action::WrappedRegister { escrow, .. } => (escrow, 500),
            Action::WrappedTransfer { escrow, .. } => (escrow, 200),
            Action::WrappedBurn { escrow, .. } => (escrow, 400),
            _ => bail!("invalid wrapped action"),
        };
        let instant = self.instant.as_ref().is_some_and(|r| r.asset.escrow == *escrow);
        let fast = *escrow == deposit::FAST_ESCROW;
        if self.instant.is_some() && !instant {
            if let Action::WrappedTransfer { to, .. } = &t.action {
                ensure!(!to.starts_with(b"ARQ-EVM-0001"), "retired EVM reserve");
            }
        }
        let state = if instant {
            ensure!(deposit::instant_allowed(self.chain, height, *escrow), "inactive instant escrow");
            if let Action::WrappedTransfer { to, .. } = &t.action {
                ensure!(!to.starts_with(b"ARQ-EVM-0001"), "native recipient required");
            }
            if let Action::WrappedBurn { units, recipient, .. } = &t.action {
                ensure!(*units <= deposit::single_limit(*escrow) && recipient != escrow && bytes.len() == 3481
                    && bytes[171] == 1, "unsupported instant withdrawal");
            }
            self.instant.as_ref().map(|r| &r.asset)
        } else if fast { self.fast.as_ref().map(|f| &f.asset) } else { self.wrapped.as_ref() }.context("unknown wrapped route")?;
        ensure!(escrow == &state.escrow, "wrong Robinhood escrow");
        let mut sender = self.accounts.get(&t.sender).cloned().unwrap_or_default();
        ensure!(
            sender.contract.is_none()
                && sender.nonce == t.nonce
                && sender.version == t.policy_version,
            "stale or unsupported spending policy"
        );
        let policy = match (&sender.policy, &t.action) {
            (None, Action::WrappedRegister { policy, .. }) if policy.address() == t.sender => {
                policy
            }
            (Some(_), Action::WrappedRegister { .. }) => bail!("already registered"),
            (Some(p), _) => p,
            _ => bail!("registration required"),
        };
        let gas = 100 + bytes.len() as u64 + policy.scheme().size(2000, 10000) as u64 + action_gas;
        ensure!(
            gas <= t.gas_limit && t.gas_limit <= MAX_GAS && t.max_fee_per_gas >= 1,
            "invalid wrapped gas budget"
        );
        let balance = state.balance(&t.sender);
        let cap = u128::from(t.gas_limit)
            .checked_mul(t.max_fee_per_gas)
            .context("fee cap overflow")?;
        ensure!(balance >= cap, "insufficient wGH0ST for maximum fee");
        let fee = u128::from(gas);
        let mut remainder = balance - fee;
        verify(policy, &t.signing_input()?, TX_DOMAIN, &e.auth)?;
        let mut burned = 0;
        let mut credit = None;
        match &t.action {
            Action::WrappedRegister { policy, .. } => {
                ensure!(
                    self.accounts.contains_key(&t.sender) || self.accounts.len() < MAX_ACCOUNTS,
                    "native account limit"
                );
                sender.policy = Some(policy.clone());
            }
            Action::WrappedTransfer { to, units, .. } => {
                ensure!(
                    *to != [0; 32] && *to != t.sender && *units > 0 && *units <= remainder,
                    "invalid wrapped transfer"
                );
                ensure!(
                    self.accounts.get(to).is_none_or(|a| a.contract.is_none()),
                    "contract cannot spend wrapped funds"
                );
                remainder -= units;
                ensure!(
                    state.balances.contains_key(to)
                        || remainder == 0
                        || state.balances.len() < MAX_ACCOUNTS,
                    "wrapped account limit"
                );
                credit = Some((
                    *to,
                    state
                        .balance(to)
                        .checked_add(*units)
                        .context("recipient overflow")?,
                ));
            }
            Action::WrappedBurn {
                recipient, units, ..
            } => {
                ensure!(
                    (if fast || instant { *recipient != [0;20] } else { *recipient == state.destination }) && *units > 0 && *units <= remainder,
                    "invalid wrapped burn or destination"
                );
                remainder -= units;
                burned = *units;
            }
            _ => unreachable!(),
        }
        let fees = state
            .fees
            .checked_add(fee)
            .context("wrapped fee overflow")?;
        let supply = state
            .supply
            .checked_sub(burned)
            .context("wrapped supply underflow")?;
        sender.nonce = sender.nonce.checked_add(1).context("nonce exhausted")?;
        let state = if instant { self.instant.as_mut().map(|r| &mut r.asset) } else if fast { self.fast.as_mut().map(|f| &mut f.asset) } else { self.wrapped.as_mut() }.expect("checked active");
        state.supply = supply;
        state.fees = fees;
        if remainder == 0 {
            state.balances.remove(&t.sender);
        } else {
            state.balances.insert(t.sender, remainder);
        }
        if let Some((to, amount)) = credit {
            state.balances.insert(to, amount);
        }
        self.accounts.insert(t.sender, sender);
        self.height = height;
        Ok(Receipt {
            height,
            tx_id: hash(&[bytes]),
            gas,
            success: true,
            root: self.root(),
            events: vec![],
            output: vec![],
            deployed: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // Public envelopes signed by GH0ST Wallet with ephemeral keys. They use a
    // fixture escrow. The test initializes the backing locally without an RPC.
    const REGISTER_A: &[u8] = include_bytes!("fixtures/bridge/register-sender.wire");
    const TRANSFER: &[u8] = include_bytes!("fixtures/bridge/transfer.wire");
    const REGISTER_B: &[u8] = include_bytes!("fixtures/bridge/register-recipient.wire");
    const BURN: &[u8] = include_bytes!("fixtures/bridge/burn.wire");
    const WRONG_RETURN: &[u8] = include_bytes!("fixtures/bridge/wrong-return.wire");

    #[test]
    fn native_actions_and_batches_charge_only_wrapped_gas_at_activation() -> Result<()> {
        use arq_crypto::Keys;
        use arq_types::{Transaction, WGH0ST_GAS_DOMAIN};
        let key = Keys::generate(Scheme::Ml)?;
        let sender = key.policy().address();
        let dest = [3; 32];
        let mut ledger = Ledger::genesis([1; 32], &[(sender, 5)])?;
        let chain = hex::decode(deposit::MAINNET)?.try_into().unwrap();
        ledger.chain = chain;
        let start = WGH0ST_GAS_ACTIVATION_HEIGHT.unwrap();
        ledger.height = start - 2;
        let mut route = FastReserve::new();
        route.credit([5; 32], sender, 100_000)?;
        ledger.fast = Some(route);
        let sign = |nonce, action, domain: &[u8]| -> Result<Envelope> {
            let tx = Transaction { chain, sender, nonce, policy_version: 0, expiry: start + 20,
                gas_limit: 10_000, max_fee_per_gas: 1, action };
            let auth = key.sign(&tx.signing_input()?, domain)?;
            Ok(Envelope { tx, auth })
        };
        let register = sign(0, Action::Register(key.policy()), WGH0ST_GAS_DOMAIN)?;
        assert!(ledger.apply(&register).is_err());
        ledger.height += 1;
        let before = ledger.root();
        assert!(ledger.apply(&sign(0, Action::Register(key.policy()), TX_DOMAIN)?).is_err());
        assert_eq!(ledger.root(), before);
        let register_gas = ledger.apply(&register)?.gas;
        let make_batch = |amounts: &[u128]| -> Result<Vec<u8>> {
            let mut body = batch::TAG.to_vec();
            body.push(amounts.len() as u8);
            for (n, amount) in amounts.iter().enumerate() {
                let wire = sign(n as u64 + 1, Action::Transfer(dest, *amount), WGH0ST_GAS_DOMAIN)?.encode()?;
                body.extend((wire.len() as u32).to_le_bytes());
                body.extend(wire);
            }
            Ok(body)
        };
        let before = ledger.root();
        assert!(ledger.apply_transfer_batch(&make_batch(&[2, 99])?).is_err());
        assert_eq!(ledger.root(), before);
        let batch = ledger.apply_transfer_batch(&make_batch(&[2,3])?)?;
        let failed_call = ledger.apply(&sign(3, Action::Call {contract:dest, value:0, args:vec![]}, WGH0ST_GAS_DOMAIN)?)?;
        assert!(!failed_call.success);
        assert_eq!(ledger.account(&sender).unwrap().balance, 0);
        assert_eq!(ledger.account(&dest).unwrap().balance, 5);
        assert_eq!(ledger.fees(), 0);
        let gas = u128::from(register_gas + batch.gas + failed_call.gas);
        let asset = &ledger.fast.as_ref().unwrap().asset;
        assert_eq!(asset.balance(&sender), 100_000 - gas);
        assert_eq!((asset.supply, asset.fees), (100_000, gas));
        let mut no_gas = ledger.clone();
        no_gas.fast = None;
        let before = no_gas.root();
        assert!(no_gas.apply(&sign(4, Action::Transfer(dest, 1), WGH0ST_GAS_DOMAIN)?).is_err());
        assert_eq!(no_gas.root(), before);
        Ok(())
    }

    #[test]
    fn wallet_sweeps_backing_less_wrapped_gas_and_preserves_native_balances() -> Result<()> {
        let register = Envelope::decode(REGISTER_A)?;
        let burn = Envelope::decode(BURN)?;
        let Action::WrappedBurn {
            recipient, units, ..
        } = burn.tx.action
        else {
            unreachable!()
        };
        let a = register.tx.sender;
        let b = burn.tx.sender;
        let mut ledger = Ledger::genesis([0; 32], &[([1; 32], 42)])?;
        ledger.chain = register.tx.chain;
        let initial = ledger.root();
        assert!(ledger.apply(&register).is_err());
        assert_eq!(ledger.root(), initial);
        ledger.wrapped = Some(Wrapped {
            escrow: [0x11; 20],
            destination: recipient,
            deposit_id: [2; 32],
            supply: PRINCIPAL,
            fees: 0,
            balances: BTreeMap::from([(a, PRINCIPAL)]),
        });
        let dir = std::env::temp_dir().join(format!("arq-wrapped-test-{}", std::process::id()));
        let store = disk::Store::open(&dir)?;
        store.init(&ledger)?;
        let mut total_fee = 0u128;
        for wire in [REGISTER_A, TRANSFER, REGISTER_B] {
            let env = Envelope::decode(wire)?;
            let receipt = store.submit(&env)?;
            total_fee += u128::from(receipt.gas);
            assert!(receipt.success);
            assert!(store.submit(&env).is_err());
            assert_eq!(store.load()?.root(), receipt.root);
        }
        let before = store.load()?.root();
        assert!(store.submit(&Envelope::decode(WRONG_RETURN)?).is_err());
        assert_eq!(store.load()?.root(), before);
        let receipt = store.submit(&burn)?;
        total_fee += u128::from(receipt.gas);
        let ledger = store.load()?;
        assert_eq!(ledger.root(), receipt.root);
        assert_eq!(ledger.account(&a).unwrap().balance, 0);
        assert_eq!(ledger.account(&b).unwrap().balance, 0);
        assert_eq!((ledger.supply, ledger.fees), (42, 0));
        let wrapped = ledger.wrapped.unwrap();
        assert!(wrapped.balances.is_empty());
        assert_eq!((wrapped.supply, wrapped.fees), (total_fee, total_fee));
        assert_eq!(units + total_fee, PRINCIPAL);
        drop(store);
        std::fs::remove_dir_all(dir)?;
        Ok(())
    }
}

#[derive(Clone)]
pub(super) struct FastReserve {
    pub(super) asset: Wrapped,
    deposits: std::collections::BTreeSet<Id>,
}

impl FastReserve {
    pub(super) fn new() -> Self {
        Self::for_escrow(deposit::FAST_ESCROW)
    }
    pub(super) fn for_escrow(escrow: [u8;20]) -> Self {
        Self { asset: Wrapped { escrow, destination: escrow,
            deposit_id: [1;32], supply:0, fees:0, balances:BTreeMap::new() }, deposits: Default::default() }
    }
    pub(super) fn credit(&mut self,id:Id,receiver:Id,units:u128) -> Result<()> {
        ensure!(units>0 && id != [0;32] && receiver != [0;32] && !self.deposits.contains(&id),"invalid or repeated deposit");
        ensure!(self.asset.balances.contains_key(&receiver)||self.asset.balances.len()<MAX_ACCOUNTS,"account limit");
        let supply=self.asset.supply.checked_add(units).context("wrapped supply overflow")?;
        let balance=self.asset.balance(&receiver).checked_add(units).context("wrapped balance overflow")?;
        self.asset.supply=supply;
        self.asset.balances.insert(receiver,balance);
        self.deposits.insert(id);
        Ok(())
    }
    pub(super) fn encode(&self)->Vec<u8>{
        let mut out=b"ARQ_FAST_RESERVE_V1".to_vec();
        out.extend(self.asset.encode());
        out.extend((self.deposits.len() as u64).to_le_bytes());
        for id in &self.deposits{out.extend(id);}
        out
    }
    pub(super) fn read(r:&mut Reader<'_>)->Result<Self>{
        Self::read_route(r, deposit::FAST_ESCROW)
    }
    pub(super) fn read_route(r: &mut Reader<'_>, escrow: [u8;20]) -> Result<Self> {
        ensure!(r.take(19)?==b"ARQ_FAST_RESERVE_V1","invalid reserve extension");
        let asset=Wrapped::read(r,true)?;
        ensure!(asset.escrow==escrow,"wrong reserve route");
        let count=u64::from_le_bytes(r.array()?);
        ensure!(count>0 && count<=r.0.len() as u64/32,"invalid deposit count");
        let mut deposits=std::collections::BTreeSet::new();
        for _ in 0..count {let id:Id=r.array()?;ensure!(id != [0;32] && deposits.last().is_none_or(|last|last<&id),"invalid deposit order");deposits.insert(id);}
        Ok(Self{asset,deposits})
    }
}

impl Ledger {
    /// Independent accounting at the local finalized tip, in 9-decimal base units.
    /// Never combine the reserve, pilot or instant escrow balances.
    pub fn reserve_totals(&self) -> Result<(u128, u128, u128, usize, usize)> {
        let route = self.fast.as_ref().context("missing fast reserve")?;
        let asset = &route.asset;
        ensure!(asset.escrow == deposit::FAST_ESCROW, "wrong reserve");
        let circulating = asset.balances.values().try_fold(0u128, |a,b| a.checked_add(*b))
            .context("reserve overflow")?;
        ensure!(circulating.checked_add(asset.fees) == Some(asset.supply), "reserve mismatch");
        Ok((asset.supply, asset.fees, circulating, asset.balances.len(), route.deposits.len()))
    }
}

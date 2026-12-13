use super::*;
use arq_evm::live;
impl Ledger {
    pub(super) fn apply_return(&mut self, height: u64, bytes: &[u8]) -> Result<Receipt> {
        let (view, buffer, units) = live::consume_return(&self.evm, self.chain, bytes)?;
        let mut asset = self
            .fast
            .as_ref()
            .context("missing fast reserve")?
            .asset
            .clone();
        let cost = units
            .checked_add(live::BURN_GAS.into())
            .context("cost overflow")?;
        let remaining = asset
            .balances
            .get(&buffer)
            .and_then(|v| v.checked_sub(cost))
            .context("missing return funds")?;
        if remaining == 0 {
            asset.balances.remove(&buffer);
        } else {
            asset.balances.insert(buffer, remaining);
        }
        asset.fees = asset
            .fees
            .checked_add(live::BURN_GAS.into())
            .context("fee overflow")?;
        asset.supply = asset
            .supply
            .checked_sub(units)
            .context("supply underflow")?;
        ensure!(
            asset
                .balances
                .values()
                .try_fold(asset.fees, |a, b| a.checked_add(*b))
                == Some(asset.supply),
            "reserve mismatch"
        );
        self.fast.as_mut().context("missing fast reserve")?.asset = asset;
        self.evm = view;
        self.height = height;
        Ok(Receipt {
            height,
            tx_id: hash(&[bytes]),
            gas: live::BURN_GAS,
            success: true,
            root: self.root(),
            output: vec![],
            events: vec![],
            deployed: None,
        })
    }
    pub fn live_view(&self, request: Option<&str>) -> Result<String> {
        ensure!(
            hex::encode(self.chain) == deposit::MAINNET,
            "wrong native chain"
        );
        let reserve = self.fast.as_ref().context("missing fast reserve")?;
        live::read(
            &self.evm,
            &reserve.asset.balances,
            self.height,
            self.root(),
            request,
        )
    }
    pub(super) fn apply_live(&mut self, body: &[u8]) -> Result<Receipt> {
        ensure!(
            hex::encode(self.chain) == deposit::MAINNET,
            "wrong native chain"
        );
        let height = self.height.checked_add(1).context("height exhausted")?;
        let asset = &self.fast.as_ref().context("missing fast reserve")?.asset;
        let update = live::execute(
            self.chain,
            height,
            self.root(),
            &self.evm,
            body,
            &asset.balances,
        )?;
        if let Some(receiver) = update.exit {
            ensure!(
                self.accounts
                    .get(&receiver)
                    .is_some_and(|a| a.policy.is_some() && a.contract.is_none()),
                "exit needs registered native recipient"
            );
        }
        ensure!(
            update.balances.len() <= MAX_ACCOUNTS,
            "wrapped account limit"
        );
        let fees = asset
            .fees
            .checked_add(update.gas as u128)
            .context("fee overflow")?;
        let sum = update
            .balances
            .values()
            .try_fold(fees, |a, x| a.checked_add(*x))
            .context("balance overflow")?;
        ensure!(sum == asset.supply, "wGH0ST supply mismatch");
        let asset = &mut self.fast.as_mut().context("missing fast reserve")?.asset;
        asset.fees = fees;
        asset.balances = update.balances;
        self.evm = update.state;
        self.height = height;
        Ok(Receipt {
            height,
            tx_id: hash(&[body]),
            gas: update.gas,
            success: true,
            root: self.root(),
            output: update.receipt,
            events: vec![],
            deployed: None,
        })
    }
}

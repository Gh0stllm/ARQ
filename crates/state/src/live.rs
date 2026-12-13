use super::*;
use arq_evm::live;
impl Ledger {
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

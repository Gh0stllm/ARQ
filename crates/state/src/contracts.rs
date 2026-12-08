use super::*;
use arq_types::{MAX_CODE, Transaction};
use arq_vm::{Call, MAX_CONTRACTS, MAX_SLOTS};
use std::sync::Arc;

pub fn contract_address(sender: Id, nonce: u64, salt: Id, code: &[u8]) -> Id {
    hash(&[
        b"ARQ_CONTRACT_V1",
        &sender,
        &nonce.to_le_bytes(),
        &salt,
        &hash(&[code]),
    ])
}
pub(super) fn encode(c: &Contract, b: &mut Vec<u8>) {
    b.extend((c.code.len() as u32).to_le_bytes());
    b.extend(c.code.iter());
    b.extend((c.slots.len() as u32).to_le_bytes());
    for (k, v) in c.slots.iter() {
        b.extend(k);
        b.extend(v);
    }
}
pub(super) fn read(r: &mut Reader<'_>) -> Result<Contract> {
    let code = r.blob(MAX_CODE)?.into();
    let n = u32::from_le_bytes(r.array()?) as usize;
    ensure!(n <= MAX_SLOTS, "contract storage limit");
    let mut slots = BTreeMap::new();
    for _ in 0..n {
        let k = r.array()?;
        let v = r.array()?;
        ensure!(
            v != [0; 32] && slots.last_key_value().is_none_or(|(last, _)| last < &k),
            "noncanonical storage"
        );
        slots.insert(k, v);
    }
    Ok(Contract {
        code,
        slots: Arc::new(slots),
    })
}
impl Ledger {
    pub(super) fn contract_action(
        &self,
        t: &Transaction,
        sender: &mut Account,
        budget: u64,
    ) -> (Outcome, World, Option<Id>) {
        let failed = || (Outcome::default(), World::new(), None);
        let mut world: World = self
            .accounts
            .iter()
            .filter_map(|(id, a)| a.contract.as_ref().map(|c| (*id, (a.balance, c.clone()))))
            .collect();
        let (address, value, args, deployed) = match &t.action {
            Action::Deploy { code, args, salt } => {
                let id = contract_address(t.sender, t.nonce, *salt, code);
                if world.len() >= MAX_CONTRACTS
                    || self
                        .accounts
                        .get(&id)
                        .is_some_and(|a| a.contract.is_some() || a.policy.is_some())
                    || (!self.accounts.contains_key(&id) && self.accounts.len() >= MAX_ACCOUNTS)
                {
                    return failed();
                }
                let balance = self.accounts.get(&id).map_or(0, |a| a.balance);
                world.insert(
                    id,
                    (
                        balance,
                        Contract {
                            code: code.clone().into(),
                            slots: Default::default(),
                        },
                    ),
                );
                (id, 0, args, Some(id))
            }
            Action::Call {
                contract,
                value,
                args,
            } => {
                let Some((balance, _)) = world.get_mut(contract) else {
                    return failed();
                };
                if sender.balance < *value {
                    return failed();
                }
                let Some(b) = balance.checked_add(*value) else {
                    return failed();
                };
                *balance = b;
                (*contract, *value, args, None)
            }
            _ => unreachable!(),
        };
        let outcome = arq_vm::execute(
            &mut world,
            Call {
                address,
                sender: t.sender,
                value,
                args: args.clone(),
            },
            budget,
        );
        if outcome.success {
            sender.balance -= value;
            (outcome, world, deployed)
        } else {
            (outcome, World::new(), None)
        }
    }
}

//! Read-only policy membership for contracts. The deployment height is deliberately
//! unset. Consensus must fix the same height in both execution and simulation.
use super::*;
use revm::{
    ContextPrecompile,
    primitives::{
        Bytes, Env, Precompile, PrecompileError, PrecompileOutput, PrecompileResult,
        StatefulPrecompile,
    },
};
use std::{collections::BTreeSet, sync::Arc};

#[cfg(not(test))]
const FIRST: Option<u64> = None;
#[cfg(test)]
const FIRST: Option<u64> = Some(1_900_000);
const ADDRESS: &str = "0x41525101000000000000000000000000000000fb";
const COST: u64 = 1200;
struct Registered(BTreeSet<Address>);

impl StatefulPrecompile for Registered {
    fn call(&self, input: &Bytes, gas: u64, _: &Env) -> PrecompileResult {
        if gas < COST {
            return Err(PrecompileError::OutOfGas.into());
        }
        // ABI address with canonical zero padding. No caller-supplied evidence.
        let mut result = [0u8; 32];
        if input.len() == 32
            && input[..12] == [0; 12]
            && self.0.contains(&Address::from_slice(&input[12..]))
        {
            result[31] = 1;
        }
        Ok(PrecompileOutput::new(COST, Bytes::copy_from_slice(&result)))
    }
}
pub(super) fn install(
    evm: &mut Evm<'_, (), &mut InMemoryDB>,
    height: u64,
    view: &View,
) -> Result<()> {
    if !FIRST.is_some_and(|first| height >= first) {
        return Ok(());
    }
    let addr = address(ADDRESS)?;
    let seats = view
        .policies
        .keys()
        .map(|a| address(a))
        .collect::<Result<_>>()?;
    let check = Precompile::Stateful(Arc::new(Registered(seats)));
    let defaults = evm.handler.pre_execution.load_precompiles();
    evm.handler.pre_execution.load_precompiles = Arc::new(move || {
        let mut next = defaults.clone();
        next.extend([(addr, ContextPrecompile::Ordinary(check.clone()))]);
        next
    });
    Ok(())
}

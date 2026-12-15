//! Read-only enrollment at a consensus height shared by execution and RPC simulation.
use super::*;
use revm::{
    ContextPrecompile,
    primitives::{
        Bytes, Env, Precompile, PrecompileError, PrecompileOutput, PrecompileResult,
        StatefulPrecompile,
    },
};
use std::{collections::BTreeSet, sync::Arc};

pub(crate) const FIRST: u64 = 93_200;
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
    if height < FIRST {
        return Ok(());
    }
    let addr = address(ADDRESS)?;
    let accounts = view
        .policies
        .keys()
        .map(|a| address(a))
        .collect::<Result<_>>()?;
    let check = Precompile::Stateful(Arc::new(Registered(accounts)));
    let defaults = evm.handler.pre_execution.load_precompiles();
    evm.handler.pre_execution.load_precompiles = Arc::new(move || {
        let mut next = defaults.clone();
        next.extend([(addr, ContextPrecompile::Ordinary(check.clone()))]);
        next
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn activation_and_canonical_membership() -> Result<()> {
        let mut view = View::default();
        let owner = Address::from([0x12; 20]);
        view.policies.insert(hx(owner), hx([42; 2656]));
        let input = [&[0; 12][..], owner.as_slice()].concat();
        let probe = |height, bytes: &[u8]| -> Result<String> {
            let request = json!({"to": ADDRESS,"data":hx(bytes)});
            let result: Value = serde_json::from_str(&simulate_for(
                serde_json::from_slice(&serde_json::to_vec(&view)?)?,
                height,
                &request.to_string(),
                true,
            )?)?;
            ensure!(result["success"] == true, "query failed");
            Ok(result["output"].as_str().unwrap().to_string())
        };
        assert_eq!(probe(FIRST - 1, &input)?, "0x");
        assert_eq!(probe(FIRST, &input)?, format!("0x{:064x}", 1));
        for bad in [&input[1..], &[0u8; 32], &[0xffu8; 32], &[0u8; 33]] {
            assert_eq!(probe(FIRST, bad)?, hx([0; 32]));
        }
        let check = Registered([owner].into_iter().collect());
        assert!(
            check
                .call(&input.into(), COST - 1, &Env::default())
                .is_err()
        );
        Ok(())
    }
}

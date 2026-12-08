use arq_types::{Id, MAX_ARGS, MAX_CODE};
use std::{collections::BTreeMap, sync::Arc};
use wasmi::{
    Config, Engine, Error, Linker, Module, Store, StoreLimits, StoreLimitsBuilder, TrapCode,
};
mod host;

pub const MAX_SLOTS: usize = 128;
pub const MAX_CONTRACTS: usize = 32;
pub const MAX_EVENTS: usize = 16;
const MAX_DEPTH: u8 = 4;
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Contract {
    pub code: Arc<[u8]>,
    pub slots: Arc<BTreeMap<Id, Id>>,
}
pub type World = BTreeMap<Id, (u128, Contract)>;
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Event {
    pub contract: Id,
    pub topics: Vec<Id>,
    pub data: Vec<u8>,
}
pub struct Call {
    pub address: Id,
    pub sender: Id,
    pub value: u128,
    pub args: Vec<u8>,
}
#[derive(Default, Debug)]
pub struct Outcome {
    pub success: bool,
    pub gas: u64,
    pub output: Vec<u8>,
    pub events: Vec<Event>,
}
struct Frame {
    world: World,
    call: Call,
    depth: u8,
    output: Vec<u8>,
    last: Vec<u8>,
    events: Vec<Event>,
    limits: StoreLimits,
}
pub fn execute(world: &mut World, call: Call, gas: u64) -> Outcome {
    frame(world, call, gas, 0)
}
fn frame(world: &mut World, call: Call, budget: u64, depth: u8) -> Outcome {
    let Some((_, contract)) = world.get(&call.address) else {
        return Outcome::default();
    };
    if depth >= MAX_DEPTH || contract.code.len() > MAX_CODE || call.args.len() > MAX_ARGS {
        return Outcome::default();
    }
    let setup = 100 + (contract.code.len() as u64).div_ceil(8);
    if setup > budget {
        return Outcome {
            gas: budget,
            ..Outcome::default()
        };
    }
    let mut config = Config::default();
    config
        .consume_fuel(true)
        .floats(false)
        .wasm_multi_memory(false)
        .wasm_tail_call(false)
        .set_max_recursion_depth(64)
        .set_max_stack_height(16 * 1024);
    let engine = Engine::new(&config);
    let Ok(module) = Module::new(&engine, contract.code.as_ref()) else {
        return Outcome {
            gas: setup,
            ..Outcome::default()
        };
    };
    let limits = StoreLimitsBuilder::new()
        .memory_size(2 * 1024 * 1024)
        .table_elements(256)
        .memories(1)
        .tables(1)
        .instances(1)
        .build();
    let data = Frame {
        world: world.clone(),
        call,
        depth,
        output: vec![],
        last: vec![],
        events: vec![],
        limits,
    };
    let mut store = Store::new(&engine, data);
    store.limiter(|f| &mut f.limits);
    store.set_fuel(budget - setup).expect("metered engine");
    let result = (|| -> Result<i32, Error> {
        let mut linker = Linker::new(&engine);
        host::link(&mut linker)?;
        let instance = linker.instantiate_and_start(&mut store, &module)?;
        let entry = instance.get_typed_func::<(), i32>(&store, "arq_main")?;
        entry.call(&mut store, ())
    })();
    let mut remaining = store.get_fuel().expect("metered engine");
    if result
        .as_ref()
        .err()
        .is_some_and(|err| err.as_trap_code() == Some(TrapCode::OutOfFuel))
    {
        remaining = 0;
    }
    let used = budget - remaining;
    if !matches!(result, Ok(0)) {
        return Outcome {
            gas: used,
            ..Outcome::default()
        };
    }
    let f = store.into_data();
    *world = f.world;
    Outcome {
        success: true,
        gas: used,
        output: f.output,
        events: f.events,
    }
}

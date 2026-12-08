use arq_vm::*;
use std::collections::BTreeMap;
fn contract(wat: &str) -> Contract {
    Contract {
        code: wat::parse_str(wat).unwrap().into(),
        slots: Default::default(),
    }
}
fn call(addr: u8) -> Call {
    Call {
        address: [addr; 32],
        sender: [9; 32],
        value: 0,
        args: vec![],
    }
}
fn module(body: &str) -> String {
    format!(
        r#"(module (import "arq_v1" "storage_store" (func $store (param i32 i32) (result i32))) (memory (export "memory") 1) (data (i32.const 32) "\01") (func (export "arq_main") (result i32) {body}))"#
    )
}
#[test]
fn traps_reverts_bounds_and_fuel_roll_back_storage() {
    for code in [
        "unreachable",
        "i32.const 1",
        "i32.const -1 i32.const 0 call $store drop i32.const 0",
        "(loop $a br $a) i32.const 0",
    ] {
        let mut world = BTreeMap::from([(
            [1; 32],
            (
                0,
                contract(&module(&format!(
                    "i32.const 0 i32.const 32 call $store drop {code}"
                ))),
            ),
        )]);
        let before = world.clone();
        let result = execute(&mut world, call(1), 8000);
        assert!(!result.success);
        assert!(result.gas > 0 && result.gas <= 8000);
        assert_eq!(world, before);
    }
}
#[test]
fn rejected_modules_include_float_wasi_and_oversized_memory() {
    for src in [
        r#"(module (func (export "arq_main") (result i32) f32.const 0 drop i32.const 0))"#,
        r#"(module (import "wasi_snapshot_preview1" "clock_time_get" (func)) (func (export "arq_main") (result i32) i32.const 0))"#,
        r#"(module (memory 1024) (func (export "arq_main") (result i32) i32.const 0))"#,
    ] {
        let mut w = World::from([([1; 32], (0, contract(src)))]);
        assert!(!execute(&mut w, call(1), 10000).success);
    }
}
#[test]
fn nested_value_storage_and_child_gas_are_atomic() {
    let parent = r#"(module (import "arq_v1" "call_contract" (func $call (param i32 i32 i32 i32 i64) (result i32))) (memory (export "memory") 1)
        (data (i32.const 32) "\05") (func (export "arq_main") (result i32) i32.const 0 i32.const 32 i32.const 64 i32.const 0 i64.const 5000 call $call))"#;
    for (body, ok) in [
        ("i32.const 0", true),
        ("unreachable", false),
        ("(loop $l br $l) i32.const 0", false),
    ] {
        let child = module(&format!("i32.const 0 i32.const 32 call $store drop {body}"));
        let mut w = World::from([
            ([1; 32], (9, contract(parent))),
            ([0; 32], (0, contract(&child))),
        ]);
        let before = w.clone();
        let r = execute(&mut w, call(1), 20000);
        assert_eq!(r.success, ok);
        assert!(r.gas < 20000);
        if ok {
            assert_eq!((w[&[1; 32]].0, w[&[0; 32]].0), (4, 5));
            assert_eq!(w[&[0; 32]].1.slots[&[0; 32]][0], 1)
        } else {
            assert_eq!(w, before)
        }
    }
}

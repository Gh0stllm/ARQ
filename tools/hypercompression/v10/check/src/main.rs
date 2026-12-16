use bincode::Options;
use risc0_zkvm::Receipt;
use std::{env, fs, path::Path};
fn verify(raw: &[u8], expected: &[u8]) -> Receipt {
    assert!(raw.len() <= 5000000);
    let r: Receipt = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(5000000)
        .reject_trailing_bytes()
        .deserialize(raw)
        .unwrap();
    r.inner.succinct().unwrap();
    r.verify(GENESIS_INDEX_ID).unwrap();
    assert_eq!(r.journal.bytes, expected);
    r
}
pub const GENESIS_INDEX_ID: [u32; 8] = [
    4067036271, 3696327636, 603085197, 672490197, 3601748423, 3720120386, 2538611069, 2114223806,
];
include!("expected.rs");
fn main() {
    assert!(env::var_os("RISC0_DEV_MODE").is_none());
    let arg = env::args().nth(1).unwrap();
    let dir = Path::new(&arg);
    let mut total = 0;
    for (i, j) in EXPECTED.iter().enumerate() {
        let path = dir.join(format!("range-{}.stark", i + 1));
        assert!(fs::metadata(&path).unwrap().len() <= 5000000);
        let raw = fs::read(path).unwrap();
        total += raw.len();
        verify(&raw, j);
    }
    assert!(total <= 5000000);
    println!("10 authenticated audit summaries, {total} bytes. Signatures require separate native verification.");
}

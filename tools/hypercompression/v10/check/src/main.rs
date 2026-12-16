use bincode::Options;
use risc0_zkvm::Receipt;
use std::{env, fs, path::Path};
fn verify(raw: &[u8], expected: &[u8], id: [u32; 8]) -> Receipt {
    assert!(raw.len() <= 5000000);
    let r: Receipt = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(5000000)
        .reject_trailing_bytes()
        .deserialize(raw)
        .unwrap();
    r.inner.succinct().unwrap();
    r.verify(id).unwrap();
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
    if env::args().nth(2).as_deref() == Some("--certificate") {
        const EXPECTED_CERT: [u8; 108] = [
            160, 134, 1, 0, 68, 175, 4, 0, 18, 199, 39, 164, 105, 203, 250, 50, 167, 164, 84, 186,
            99, 136, 97, 198, 35, 167, 98, 231, 14, 93, 208, 55, 223, 102, 221, 10, 31, 175, 60,
            97, 174, 96, 121, 252, 87, 51, 15, 75, 78, 53, 137, 155, 9, 224, 83, 145, 6, 181, 178,
            187, 61, 90, 29, 168, 117, 102, 103, 155, 236, 119, 98, 157, 36, 44, 10, 96, 192, 0,
            89, 66, 157, 98, 53, 118, 29, 210, 242, 181, 131, 78, 186, 214, 6, 120, 71, 227, 12,
            72, 18, 180, 157, 127, 162, 216, 15, 15, 15, 15,
        ];
        const CERT_ID: [u32; 8] = [
            2816904915, 4213493548, 94980879, 2825448385, 4066785804, 2670212913, 1221247481,
            1888331747,
        ];
        let path = dir.join("cert-100000.stark");
        assert!(fs::metadata(&path).unwrap().len() <= 5000000);
        verify(&fs::read(path).unwrap(), &EXPECTED_CERT, CERT_ID);
        println!("Verified block 100000 certificate against pinned public keys and digest.");
    }
    let mut total = 0;
    for (i, j) in EXPECTED.iter().enumerate() {
        let path = dir.join(format!("range-{}.stark", i + 1));
        assert!(fs::metadata(&path).unwrap().len() <= 5000000);
        let raw = fs::read(path).unwrap();
        total += raw.len();
        verify(&raw, j, GENESIS_INDEX_ID);
    }
    assert!(total <= 5000000);
    println!("10 authenticated audit summaries, {total} bytes. Signatures require separate native verification.");
}

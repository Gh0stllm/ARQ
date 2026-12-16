// CPU-only verification against the pinned sample journals for this experiment.
use bincode::Options;
use risc0_zkvm::Receipt;
use std::{env, fs, path::Path};
include!("samples.rs");

fn verify(path: &Path, expected: &[u8; 144]) {
    assert!(fs::metadata(path).unwrap().len() <= 5_000_000);
    let raw = fs::read(path).unwrap();
    let receipt: Receipt = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(5_000_000)
        .reject_trailing_bytes()
        .deserialize(&raw)
        .unwrap();
    receipt.inner.succinct().unwrap();
    receipt.verify(IMAGE).unwrap();
    assert_eq!(receipt.journal.bytes.as_slice(), expected);
}
fn main() {
    assert!(env::var_os("RISC0_DEV_MODE").is_none());
    let args: Vec<_> = env::args().collect();
    assert!(
        args.len() == 2 || args.len() == 4 || args.len() == 5,
        "expected RECEIPTS [FIRST LAST [LABEL]]"
    );
    let dir = Path::new(&args[1]);
    let mut checked = 0;
    for &(base, ref expected) in SAMPLES {
        let label = match args.get(4).map(String::as_str) {
            Some("parallel") if base == "paired" => "parallel",
            Some("wide") if base == "paired" => "wide",
            Some("wideparallel") if base == "paired" => "wideparallel",
            _ => base,
        };
        let get = |i: usize| u32::from_le_bytes(expected[i..i + 4].try_into().unwrap());
        for (i, word) in IMAGE.iter().enumerate() {
            assert_eq!(get(4 * i), *word);
        }
        let (a, b) = (get(32), get(36));
        if args.len() == 5 && args[4] != label {
            continue;
        }
        if args.len() >= 4 && (a.to_string() != args[2] || b.to_string() != args[3]) {
            continue;
        }
        verify(
            &dir.join(label).join(format!("v13-{a}-{b}.stark")),
            expected,
        );
        println!(
            "verified {label} {a}-{b}, {} legacy, {} paired",
            get(104),
            get(108)
        );
        checked += 1;
    }
    assert!(checked > 0, "no published sample for the requested bounds");
    println!("Accepted {checked} sample receipt(s). Overlapping ranges are not additive.");
}

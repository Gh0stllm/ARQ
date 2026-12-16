use bincode::Options;
use risc0_zkvm::Receipt;
use sha2::{Digest, Sha256};
pub const GENESIS_INDEX_ID: [u32; 8] = [
    1565044474, 1834451424, 468674861, 2983650088, 2415847929, 3996677687, 526124131, 404166068,
];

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

fn main() {
    let mut args = std::env::args().skip(1);
    let raw = std::fs::read(args.next().expect("receipt file")).unwrap();
    let digest: [u8; 32] = [
        186, 163, 176, 23, 213, 40, 165, 162, 71, 8, 110, 179, 161, 45, 194, 112, 203, 49, 217, 69,
        167, 115, 161, 170, 248, 37, 200, 122, 174, 33, 22, 166,
    ];
    if let Some(path) = args.next() {
        let index = std::fs::read(path).unwrap();
        assert_eq!(index.len(), 4000000);
        assert_eq!(
            format!("{:x}", Sha256::digest(&index)),
            "a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e"
        );
        let mut folded = [0u8; 32];
        for chunk in index.chunks_exact(2000000) {
            folded = Sha256::new()
                .chain_update(folded)
                .chain_update(Sha256::digest(chunk))
                .finalize()
                .into();
        }
        assert_eq!(digest, folded);
    }
    let mut journal: Vec<u8> = GENESIS_INDEX_ID
        .into_iter()
        .chain([0x39494c48, 1, 100000, 0])
        .flat_map(u32::to_le_bytes)
        .collect();
    journal.extend(25672510034u64.to_le_bytes());
    journal.extend(digest);
    verify(&raw, &journal);
    println!("Helix index verified for heights 1 through 100000. No signature or state transition verification.");
}

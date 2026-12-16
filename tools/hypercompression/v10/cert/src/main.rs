use bincode::Options;
use risc0_zkvm::{default_executor, default_prover, ExecutorEnv, ProverOpts, Receipt};
use sha2::{Digest, Sha256};
use std::{env, fs, io::Write, path::Path, time::Instant};
include!(concat!(env!("OUT_DIR"), "/methods.rs"));
fn verify(raw: &[u8], expected: &[u8]) -> Receipt {
    assert!(raw.len() <= 5000000);
    let r: Receipt = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(5000000)
        .reject_trailing_bytes()
        .deserialize(raw)
        .unwrap();
    r.inner.succinct().unwrap();
    r.verify(AHP_FIVE_CHECK_ID).unwrap();
    assert_eq!(r.journal.bytes, expected);
    r
}
fn main() {
    assert!(env::var_os("RISC0_DEV_MODE").is_none());
    let args: Vec<_> = env::args().collect();
    let dir = Path::new(&args[2]);
    let h: u32 = args[3].parse().unwrap();
    assert!((1..=100000).contains(&h));
    let data = fs::read(dir.join(format!("{h}.commit"))).unwrap();
    let roster = fs::read(dir.join("transition.bin")).unwrap();
    let row = fs::read(dir.join("checked.rows")).unwrap();
    let i = (h as usize - 1) * 72;
    let header = [h, data.len() as u32];
    let mut expected: Vec<u8> = header.into_iter().flat_map(u32::to_le_bytes).collect();
    expected.extend(Sha256::digest(&data));
    expected.extend(&row[i + 4..i + 72]);
    let path = dir.join(format!("cert-{h}.stark"));
    if args[1] == "verify" {
        verify(&fs::read(path).unwrap(), &expected);
        println!("verified certificate {h}");
        return;
    }
    let mut b = ExecutorEnv::builder();
    b.segment_limit_po2(20)
        .write_slice(&header)
        .write_slice(&roster[..55308])
        .write_slice(&data);
    let e = b.build().unwrap();
    let now = Instant::now();
    if args[1] == "execute" {
        let x = default_executor().execute(e, AHP_FIVE_CHECK_ELF).unwrap();
        assert_eq!(x.journal.bytes, expected);
        println!("cycles {} elapsed {:?}", x.cycles(), now.elapsed());
        return;
    }
    assert_eq!(args[1], "prove");
    assert_eq!(env::var("RISC0_PROVER").unwrap(), "local");
    let p = default_prover()
        .prove_with_opts(e, AHP_FIVE_CHECK_ELF, &ProverOpts::succinct())
        .unwrap();
    let raw = bincode::serialize(&p.receipt).unwrap();
    verify(&raw, &expected);
    fs::File::create_new(path).unwrap().write_all(&raw).unwrap();
    println!(
        "certificate {h} bytes {} elapsed {:?}",
        raw.len(),
        now.elapsed()
    );
}

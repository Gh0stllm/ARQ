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
    r.verify(GENESIS_INDEX_ID).unwrap();
    assert_eq!(r.journal.bytes, expected);
    r
}
fn main() {
    assert!(env::var_os("RISC0_DEV_MODE").is_none());
    let args: Vec<_> = env::args().collect();
    let dir = Path::new(&args[2]);
    let data = fs::read(dir.join("index.bin")).unwrap();
    let rows = fs::read(dir.join("checked.rows")).unwrap();
    assert_eq!(data.len(), 4000000);
    assert_eq!(rows.len(), 7200000);
    let mut size = 0;
    println!("image {:?}", GENESIS_INDEX_ID);
    for (s, (page, r)) in data
        .chunks_exact(400000)
        .zip(rows.chunks_exact(720000))
        .enumerate()
    {
        let mut total = 0u64;
        let mut a = 0;
        let mut b = 0;
        if s > 0 {
            assert_eq!(rows[s * 720000 - 36..s * 720000 - 4], r[4..36]);
        }
        for (x, y) in page.chunks_exact(40).zip(r.chunks_exact(72)) {
            total += u32::from_le_bytes(x[4..8].try_into().unwrap()) as u64;
            a += u16::from_le_bytes(y[68..70].try_into().unwrap()).count_ones();
            b += u16::from_le_bytes(y[70..72].try_into().unwrap()).count_ones();
        }
        let mut expected: Vec<u8> = [0x41514c48u32, 10, s as u32, a, b]
            .into_iter()
            .flat_map(u32::to_le_bytes)
            .collect();
        expected.extend(total.to_le_bytes());
        expected.extend(&r[4..36]);
        expected.extend(&r[719964..719996]);
        expected.extend(Sha256::digest(page));
        expected.extend(Sha256::digest(r));
        let path = dir.join(format!("range-{}.stark", s + 1));
        let now = Instant::now();
        if args[1] == "verify" || (args[1] == "prove" && path.exists()) {
            let raw = fs::read(path).unwrap();
            verify(&raw, &expected);
            size += raw.len();
        } else {
            let mut builder = ExecutorEnv::builder();
            builder
                .segment_limit_po2(20)
                .write_slice(&[s as u32])
                .write_slice(page)
                .write_slice(r);
            let e = builder.build().unwrap();
            if args[1] == "execute" {
                let x = default_executor().execute(e, GENESIS_INDEX_ELF).unwrap();
                assert_eq!(x.journal.bytes, expected);
                println!("cycles {}", x.cycles());
                continue;
            }
            assert_eq!(args[1], "prove");
            assert_eq!(env::var("RISC0_PROVER").unwrap(), "local");
            let p = default_prover()
                .prove_with_opts(e, GENESIS_INDEX_ELF, &ProverOpts::succinct())
                .unwrap();
            let raw = bincode::serialize(&p.receipt).unwrap();
            verify(&raw, &expected);
            size += raw.len();
            fs::File::create_new(path).unwrap().write_all(&raw).unwrap();
        }
        println!(
            "range {} legacy {} dual {} cumulative bytes {} elapsed {:?}",
            s + 1,
            a,
            b,
            size,
            now.elapsed()
        );
        std::io::stdout().flush().unwrap();
    }
    assert!(size <= 5000000);
}

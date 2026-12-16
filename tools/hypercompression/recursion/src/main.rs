//! Supplementary projection check. The native.py driver enforces full signature verification.
use bincode::Options;
use risc0_zkvm::{default_executor, default_prover, ExecutorEnv, ProverOpts, Receipt};
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{Read, Write},
    time::Instant,
};
include!(concat!(env!("OUT_DIR"), "/methods.rs"));

fn expected(rows: &[u8]) -> Vec<u8> {
    assert_eq!(rows.len(), 9600 * 128);
    // Public snapshot pin from an independent dual-signature pass on the archive.
    assert_eq!(
        format!("{:x}", Sha256::digest(rows)),
        "f3cc7a82dab1cbce1c75209ed29398a3649f0254751d482d8d35d4b48af8c675",
        "mismatched snapshot"
    );
    let mut out = b"ARQ-AHP2-STARK01".to_vec();
    out.extend(Sha256::digest(rows));
    out.extend(&rows[8..40]);
    out.extend(&rows[rows.len() - 88..rows.len() - 56]);
    out.extend(77986u32.to_le_bytes());
    out
}

fn check(bytes: &[u8], journal: &[u8]) -> Result<(), String> {
    let receipt: Receipt = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(2_000_000)
        .reject_trailing_bytes()
        .deserialize(bytes)
        .map_err(|e| e.to_string())?;
    receipt.inner.succinct().map_err(|e| e.to_string())?;
    receipt
        .verify(ARQ_ROLLUP_CHECK_ID)
        .map_err(|e| e.to_string())?;
    if receipt.journal.bytes != journal {
        return Err("wrong statement".into());
    }
    Ok(())
}

fn main() {
    let args: Vec<_> = env::args().collect();
    assert!(args.len() == 3 && ["execute", "prove", "verify"].contains(&args[1].as_str()));
    assert!(env::var_os("RISC0_DEV_MODE").is_none());
    let mut rows = Vec::new();
    std::io::stdin()
        .take(9600 * 128 + 1)
        .read_to_end(&mut rows)
        .unwrap();
    let journal = expected(&rows);
    let start = Instant::now();
    let bytes = if args[1] == "verify" {
        assert!(fs::metadata(&args[2]).unwrap().len() <= 2_000_000);
        fs::read(&args[2]).unwrap()
    } else {
        assert_eq!(env::var("RISC0_PROVER").as_deref(), Ok("ipc"));
        let input = ExecutorEnv::builder()
            .segment_limit_po2(19)
            .write_slice(&rows)
            .build()
            .unwrap();
        if args[1] == "execute" {
            let s = default_executor()
                .execute(input, ARQ_ROLLUP_CHECK_ELF)
                .unwrap();
            assert_eq!(s.journal.bytes, journal);
            println!("execution only: {} segments", s.segments.len());
            return;
        }
        let info = default_prover()
            .prove_with_opts(input, ARQ_ROLLUP_CHECK_ELF, &ProverOpts::succinct())
            .unwrap();
        assert!(info.stats.segments > 1);
        println!(
            "segments={} cycles={} proving={:?} seal={}",
            info.stats.segments,
            info.stats.total_cycles,
            start.elapsed(),
            info.receipt.seal_size()
        );
        bincode::serialize(&info.receipt).unwrap()
    };
    let t = Instant::now();
    check(&bytes, &journal).unwrap();
    println!(
        "verified in {:?}, bytes={}, image={:?}",
        t.elapsed(),
        bytes.len(),
        ARQ_ROLLUP_CHECK_ID
    );
    let mut bad = bytes.clone();
    let mid = bad.len() / 2;
    bad[mid] ^= 1;
    assert!(check(&bad, &journal).is_err());
    let mut wrong = journal.clone();
    wrong[16] ^= 1;
    assert!(check(&bytes, &wrong).is_err());
    assert!(check(&bytes[..bytes.len() - 1], &journal).is_err());
    println!("altered seal, mismatched input and truncated receipt rejected");
    if args[1] == "prove" {
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&args[2])
            .unwrap()
            .write_all(&bytes)
            .unwrap();
    }
}

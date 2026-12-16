//! Single dual-signature vote proof, relative to the caller-provided expected record.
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
    assert_eq!(rows.len(), 66496);
    let mut out = b"ARQ-PAIR-CHECK01".to_vec();
    out.extend(Sha256::digest(rows));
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
        .verify(ARQ_PAIR_CHECK_ID)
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
        .take(66496 + 1)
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
                .execute(input, ARQ_PAIR_CHECK_ELF)
                .unwrap();
            assert_eq!(s.journal.bytes, journal);
            println!("execution only: {} segments", s.segments.len());
            return;
        }
        let info = default_prover()
            .prove_with_opts(input, ARQ_PAIR_CHECK_ELF, &ProverOpts::succinct())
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
        ARQ_PAIR_CHECK_ID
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

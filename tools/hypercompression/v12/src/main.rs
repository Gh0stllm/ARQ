mod batch;
mod statement;
mod wots;
use p3_baby_bear::BabyBear;
use p3_challenger::{HashChallenger, SerializingChallenger32};
use p3_commit::ExtensionMmcs;
use p3_field::extension::BinomialExtensionField;
use p3_fri::{FriParameters, TwoAdicFriPcs};
use p3_keccak_air::generate_trace_rows;
use p3_merkle_tree::MerkleTreeMmcs;
use p3_sha256::Sha256;
use p3_symmetric::{CompressionFunctionFromHasher, SerializingHasher};
use p3_uni_stark::{
    Proof, StarkConfig, prove_with_preprocessed, setup_preprocessed, verify_with_preprocessed,
};
use sha2::Digest;
use std::{env, fs, time::Instant};
use wots::Wots;
type F = BabyBear;
type E = BinomialExtensionField<F, 4>;
type H = SerializingHasher<Sha256>;
type C = CompressionFunctionFromHasher<Sha256, 2, 32>;
type M = MerkleTreeMmcs<F, u8, H, C, 2, 32>;
type X = ExtensionMmcs<F, E, M>;
type Pcs = TwoAdicFriPcs<F, p3_dft::Radix2DitParallel<F>, M, X>;
type Ch = SerializingChallenger32<F, HashChallenger<u8, Sha256, 32>>;
type Config = StarkConfig<Pcs, E, Ch>;
fn config() -> Config {
    let m = M::new(H::new(Sha256), C::new(Sha256), 3);
    let params = FriParameters::new_benchmark(X::new(m.clone()));
    Config::new(
        Pcs::new(Default::default(), m, params),
        Ch::from_hasher(vec![], Sha256),
    )
}
fn main() {
    let args: Vec<_> = env::args().collect();
    let cfg = config();
    assert!((3..=5).contains(&args.len()));
    let air = if args.len() == 5 {
        assert!(matches!(args[4].as_str(), "pilot" | "full"));
        batch::fused(std::path::Path::new(&args[3]), args[4] == "pilot")
    } else if args.len() == 4 {
        let raw = fs::read(&args[3]).unwrap();
        assert!(statement::HASHES.contains(&hex::encode(sha2::Sha256::digest(&raw)).as_str()));
        statement::build(&raw, false)
    } else {
        let raw = hex::decode(include!("../layer.rs").trim()).unwrap();
        assert_eq!(
            hex::encode(sha2::Sha256::digest(&raw)),
            "391654982cf03a5f909000a1fc3bf7a3a6329cd7903ffbd75ad33e950a1152fc"
        );
        Wots::new(&raw, 67)
    };
    let log = (24 * air.0.len()).next_power_of_two().ilog2() as usize;
    let main_bytes = (1u64 << log) * p3_keccak_air::NUM_KECCAK_COLS as u64 * 4;
    println!(
        "schedule {} rows {} main_bytes {}",
        air.0.len(),
        1u64 << log,
        main_bytes
    );
    if args[1] == "export" {
        // Public benchmark witness only. One thread per maximal linked path.
        use std::io::Write;
        let mut f = std::io::BufWriter::new(std::fs::File::create_new(&args[2]).unwrap());
        let inputs = air.inputs();
        for (step, mut input) in air.0.iter().zip(inputs) {
            for lane in step.initial {
                f.write_all(&lane.to_le_bytes()).unwrap();
            }
            f.write_all(&[step.first as u8, step.right as u8, step.end.is_some() as u8])
                .unwrap();
            keccak::f1600(&mut input);
            for lane in &input[..4] {
                f.write_all(&lane.to_le_bytes()).unwrap();
            }
        }
        f.flush().unwrap();
        return;
    }
    if args[1] == "check" {
        let inputs = air.inputs();
        assert_eq!(inputs.len(), air.0.len());
        println!("native schedule replay passed, no proof");
        return;
    }
    if log >= 19 {
        assert_eq!(
            env::var("HELIX_LARGE_MEMORY").as_deref(),
            Ok("1"),
            "large trace requires a dedicated high-memory machine"
        );
    }
    let now = Instant::now();
    let (pk, vk) = setup_preprocessed(&cfg, &air, log).unwrap().unwrap();
    println!(
        "permutations {} rows {} setup {:?}",
        air.0.len(),
        1 << log,
        now.elapsed()
    );
    if args[1] == "prove" {
        let start = Instant::now();
        let trace = generate_trace_rows::<F>(air.inputs(), 1);
        let p = prove_with_preprocessed(&cfg, &air, trace, &[], Some(&pk)).unwrap();
        println!("proving {:?}", start.elapsed());
        let b = postcard::to_allocvec(&p).unwrap();
        println!(
            "bytes {} sha256 {}",
            b.len(),
            hex::encode(sha2::Sha256::digest(&b))
        );
        fs::write(&args[2], b).unwrap();
    } else {
        assert!(matches!(args[1].as_str(), "verify" | "negative"));
    }
    assert!(fs::metadata(&args[2]).unwrap().len() < 5000000);
    let b = fs::read(&args[2]).unwrap();
    let (p, tail) = postcard::take_from_bytes::<Proof<Config>>(&b).unwrap();
    assert!(tail.is_empty());
    assert_eq!(p.degree_bits, log);
    let t = Instant::now();
    verify_with_preprocessed(&cfg, &air, &p, &[], Some(&vk)).unwrap();
    println!("verified {:?}", t.elapsed());

    if args[1] == "negative" {
        for test in [
            "seed",
            "address",
            "start",
            "padding",
            "capacity",
            "endpoint",
            "continuation",
            "direction",
        ] {
            let mut bad = Wots(air.0.clone());
            if test == "direction" && args.len() == 3 {
                continue;
            }
            match test {
                "seed" => bad.0[0].initial[0] ^= 1,
                "address" => bad.0[0].initial[7] ^= 1 << 56,
                "start" => bad.0[0].initial[8] ^= 1,
                "padding" => bad.0[0].initial[12] ^= 1,
                "capacity" => bad.0[0].initial[24] ^= 1,
                "endpoint" => bad.0.iter_mut().find_map(|x| x.end.as_mut()).unwrap()[0] ^= 1,
                "direction" => {
                    bad.0
                        .iter_mut()
                        .find(|x| x.right && !x.first)
                        .unwrap()
                        .right = false
                }
                _ => bad.0.iter_mut().find(|x| x.end.is_none()).unwrap().end = Some([0; 32]),
            }
            let (_, bad_vk) = setup_preprocessed(&cfg, &bad, log).unwrap().unwrap();
            assert!(verify_with_preprocessed(&cfg, &bad, &p, &[], Some(&bad_vk)).is_err());
            println!("rejected {test}");
        }
    }
}
#[test]
#[should_panic]
fn zero_step_must_match() {
    let mut raw = hex::decode(include!("../layer.rs").trim()).unwrap();
    raw[65] |= 0xf0;
    raw[2241] = raw[97] ^ 1;
    Wots::new(&raw, 67);
}

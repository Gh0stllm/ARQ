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
    let raw = hex::decode(include!("../layer.rs").trim()).unwrap();
    assert_eq!(
        hex::encode(sha2::Sha256::digest(&raw)),
        "391654982cf03a5f909000a1fc3bf7a3a6329cd7903ffbd75ad33e950a1152fc"
    );
    let air = Wots::new(&raw, 67);
    let log = (24 * air.0.len()).next_power_of_two().ilog2() as usize;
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
        assert_eq!(args[1], "verify");
    }
    let b = fs::read(&args[2]).unwrap();
    let (p, tail) = postcard::take_from_bytes::<Proof<Config>>(&b).unwrap();
    assert!(tail.is_empty());
    assert_eq!(p.degree_bits, log);
    let t = Instant::now();
    verify_with_preprocessed(&cfg, &air, &p, &[], Some(&vk)).unwrap();
    println!("verified {:?}", t.elapsed());
}

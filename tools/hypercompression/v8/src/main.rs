use fips204::{
    ml_dsa_65 as legacy, ml_dsa_87 as ml,
    traits::{SerDes as _, Signer as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_256s as slh,
    traits::{Signer as _, Verifier as _},
};
use hex_literal::hex;
use sha3::{Digest, Sha3_256};
use std::{env, fs, path::Path};
const CHAIN: [u8; 32] = hex!("72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f");
const SET: [u8; 32] = hex!("ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101");
fn hash(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha3_256::new();
    for p in parts {
        h.update(p)
    }
    h.finalize().into()
}
fn audit(d: &Path) {
    let raw = fs::read("../../ops/failover/transition.bin").unwrap();
    let mut c = vec![];
    let mut keys = vec![];
    for a in raw[..12 * 1953].chunks_exact(1953) {
        assert_eq!(a[0], 1);
        c.extend(a);
        c.extend(1u64.to_le_bytes());
        keys.push(legacy::PublicKey::try_from_bytes(a[1..].try_into().unwrap()).unwrap());
    }
    assert_eq!(hash(&[b"ARQ_COMMITTEE_V1", &c]), SET);
    let mut total = 0;
    for h in 95515..=105114u64 {
        let b = fs::read(d.join(format!("{h}.commit"))).unwrap();
        assert_eq!(b[19..27], h.to_le_bytes());
        let p = 39 + u32::from_le_bytes(b[35..39].try_into().unwrap()) as usize;
        let k = b[p] as usize;
        assert!((8..=12).contains(&k));
        let q = p + 2 + 3312 * k;
        let v = &b[q..q + 202];
        assert_eq!(v[17..49], CHAIN);
        assert_eq!(v[81..97], b[19..35]);
        assert_eq!(v[129..161], hash(&[&b[39..p]]));
        let block = hash(&[b"ARQ_LOCAL_BLOCK_V1", &SET, &v[97..193]]);
        let mut mask = 0u16;
        for item in b[p + 1..q - 1].chunks_exact(3312) {
            let seat = u16::from_le_bytes(item[..2].try_into().unwrap());
            assert!(seat < 12 && mask & (1 << seat) == 0);
            mask |= 1 << seat;
            assert_eq!(item[2], 1);
            let domain = b"ARQ_VOTE_V1";
            let msg = [
                &domain[..],
                &CHAIN,
                &SET,
                &b[19..35],
                &[2],
                &item[..2],
                &[1],
                &block,
            ]
            .concat();
            assert!(keys[seat as usize].verify(&msg, item[3..].try_into().unwrap(), domain));
            total += 1;
        }
        if p == 39 + 3481 && b[39 + 114] == 10 {
            let cat = b[q..]
                .chunks_exact(34622)
                .fold(0u16, |a, b| a | (1 << b[202]));
            assert!(v[201] == 1 && (mask & cat).count_ones() >= 8);
        }
    }
    println!("legacy precommits {total}");
}
// Ephemeral test identities, never production keys or ARQ consensus messages.
fn forks() {
    let ctx = b"ARQ_HELIX_SIM_V8";
    let mut a = 0u16;
    let mut b = 0u16;
    for i in 0..12u8 {
        let (m, ms) = ml::try_keygen().unwrap();
        let (s, ss) = slh::try_keygen().unwrap();
        for branch in 0..=1u8 {
            let msg = [ctx.as_slice(), &[i, branch], &95515u64.to_le_bytes()].concat();
            let mut x = ms.try_sign(&msg, ctx).unwrap();
            let mut y = ss.try_sign(&msg, ctx, false).unwrap();
            assert!(m.verify(&msg, &x, ctx) && s.verify(&msg, &y, ctx));
            let mut wrong = msg.clone();
            wrong[ctx.len() + 1] ^= 1;
            assert!(!m.verify(&wrong, &x, ctx) && !s.verify(&wrong, &y, ctx));
            x[4] ^= 1;
            y[4] ^= 1;
            assert!(!m.verify(&msg, &x, ctx) && !s.verify(&msg, &y, ctx));
            if branch == 0 {
                a |= 1 << i
            } else {
                b |= 1 << i
            }
        }
    }
    assert_eq!(a & b, 4095);
    let mut counts = [0usize; 13];
    for x in 0..=a {
        if x.count_ones() != 8 {
            continue;
        }
        for y in 0..=b {
            if y.count_ones() == 8 {
                counts[(x & y).count_ones() as usize] += 1
            }
        }
    }
    assert_eq!(counts.iter().sum::<usize>(), 495 * 495);
    assert_eq!(counts[..4], [0; 4]);
    println!(
        "two test statements per seat, valid dual masks {a} {b}, overlap histogram {counts:?}"
    );
}
fn main() {
    let arg = env::args().nth(1).unwrap();
    if arg == "forks" {
        forks()
    } else {
        audit(Path::new(&arg))
    }
}

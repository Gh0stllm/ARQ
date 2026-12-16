use fips204::{
    ml_dsa_65 as legacy, ml_dsa_87 as ml,
    traits::{SerDes as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_256s as slh,
    traits::{SerDes as _, Verifier as _},
};
use hex_literal::hex;
use sha2::Sha256;
use sha3::{Digest, Sha3_256};
pub type Id = [u8; 32];
pub const CHAIN: Id = hex!("72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f");
pub const START: Id = hex!("e8a0674cb042f00961a62cba51fd5ab5516fd811b176d5754082b2166b94c1b4");
pub const SWITCH: Id = hex!("59bca3807866861a8cf8b47366623e03e45a79ac5ab8c8ec0fc6ac2ccddeb379");
pub const TIP: Id = hex!("242c0a60c00059429d6235761dd2f2b5834ebad6067847e30c4812b49d7fa2d8");
const FIRST: [Id; 3] = [
    hex!("497edda10a22774729319a1644102519330fa417fd552b20f168395aa1b640f4"),
    hex!("f03841b5bae6c8f304ce5930b897dd6e064acc8f491630bd862048a6f4e72e9b"),
    hex!("16697a669035db6fbf83273e49c7f2b521d81875f646d579e72b5e5d3fa18404"),
];
const SET: [Id; 2] = [
    hex!("7baf5dd8f4a7b9cd8489f1d157a13a0589343a01cb5b0adf84208a219de8c19f"),
    hex!("ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101"),
];
const CAT: [Id; 2] = [
    hex!("f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a"),
    hex!("8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6"),
];
const CTX: &[u8] = b"ARQ_CAT5_BLOCK_V1";
pub fn sha(b: &[u8]) -> Id {
    Sha256::digest(b).into()
}
fn hash(parts: &[&[u8]]) -> Id {
    let mut d = Sha3_256::new();
    for p in parts {
        d.update(p)
    }
    d.finalize().into()
}
struct Seat(legacy::PublicKey, ml::PublicKey, slh::PublicKey);
pub struct Keys(Vec<Seat>);
impl Seat {
    fn dual(&self, m: &[u8], sig: &[u8], ctx: &[u8]) {
        assert!(
            self.1.verify(m, sig[..4627].try_into().unwrap(), ctx),
            "ML-DSA-87"
        );
        assert!(
            self.2.verify(m, sig[4627..].try_into().unwrap(), ctx),
            "SLH-DSA-SHAKE-256s"
        );
    }
}
fn add(mask: &mut u16, s: usize, n: usize) {
    assert!(s < n && *mask & (1 << s) == 0, "duplicate or unknown voter");
    *mask |= 1 << s;
}
impl Keys {
    pub fn load(raw: &[u8]) -> Self {
        assert_eq!(raw.len(), 658974);
        let domain = &b"ARQ_ROSTER_HANDOFF_V1"[..];
        let mut msg = [domain, &CHAIN, &79125u64.to_le_bytes(), &SWITCH].concat();
        let (old, new) = raw.split_at(1953 * 12);
        let mut c = vec![];
        let mut seats = vec![];
        for (i, k) in old.chunks_exact(1953).enumerate() {
            let t = &new[i * 2656..(i + 1) * 2656];
            assert_eq!(k[0], 1);
            seats.push(Seat(
                legacy::PublicKey::try_from_bytes(k[1..].try_into().unwrap()).unwrap(),
                ml::PublicKey::try_from_bytes(t[..2592].try_into().unwrap()).unwrap(),
                slh::PublicKey::try_from_bytes(t[2592..].try_into().unwrap()).unwrap(),
            ));
            c.extend(k);
            c.extend(1u64.to_le_bytes());
            if i == 3 || i == 11 {
                let role = (i == 11) as usize;
                assert_eq!(hash(&[b"ARQ_COMMITTEE_V1", &c]), SET[role]);
                assert_eq!(
                    hash(&[b"ARQ_CAT5_ROSTER_V1", &CHAIN, &new[..(i + 1) * 2656]]),
                    CAT[role]
                );
                msg.extend(SET[role]);
                msg.extend(CAT[role]);
                msg.extend(if i == 3 { [4, 3] } else { [12, 8] });
            }
        }
        assert_eq!(&raw[55308..55310], &[4, 12]);
        let mut masks = [0; 2];
        for (i, x) in raw[55310..].chunks_exact(37729).enumerate() {
            let role = (i >= 4) as usize;
            let s = x[0] as usize;
            add(&mut masks[role], s, [4, 12][role]);
            let m = [msg.as_slice(), &[role as u8, x[0]]].concat();
            assert!(
                seats[s]
                    .0
                    .verify(&m, x[1..3310].try_into().unwrap(), domain),
                "handoff legacy"
            );
            seats[s].dual(&m, &x[3310..], domain);
        }
        assert_eq!(masks, [15, 4095]);
        Self(seats)
    }
    pub fn verify(&self, h: u64, b: &[u8]) -> Row {
        assert!((1..=100000).contains(&h));
        let epoch = (h >= 79125) as usize;
        let (n, min) = [(4, 3), (12, 8)][epoch];
        assert_eq!(
            &b[..19],
            if h <= 3 {
                b"ARQ_LOCAL_COMMIT_V1"
            } else {
                b"ARQ_LOCAL_COMMIT_V2"
            }
        );
        assert_eq!(b[19..27], h.to_le_bytes());
        let p = 39 + u32::from_le_bytes(b[35..39].try_into().unwrap()) as usize;
        assert!(p > 39 && p <= 36000039);
        let k = b[p] as usize;
        assert!((min..=n).contains(&k));
        let q = p + 1 + 3312 * k;
        let mut cat = 0;
        let tx = hash(&[&b[39..p]]);
        let (parent, root) = if h <= 3 {
            assert_eq!(b.len(), q);
            (
                if h == 1 { START } else { FIRST[h as usize - 2] },
                FIRST[h as usize - 1],
            )
        } else {
            let m = b[q] as usize;
            assert!((min..=n).contains(&m));
            assert_eq!(b.len(), q + 1 + m * 34622);
            let v = &b[q + 1..q + 203];
            assert_eq!(&v[..17], CTX);
            assert_eq!(v[17..49], CHAIN);
            assert_eq!(v[49..81], CAT[epoch]);
            assert_eq!(v[81..97], b[19..35]);
            assert_eq!(v[129..161], tx, "unsigned body mismatch {h}");
            assert!(v[201] <= 1);
            for x in b[q + 1..].chunks_exact(34622) {
                assert_eq!(&x[..202], v);
                let s = x[202] as usize;
                add(&mut cat, s, n);
                self.0[s].dual(&x[..203], &x[203..], CTX);
            }
            (
                v[97..129].try_into().unwrap(),
                v[161..193].try_into().unwrap(),
            )
        };
        let block = hash(&[b"ARQ_LOCAL_BLOCK_V1", &SET[epoch], &parent, &tx, &root]);
        let mut legacy = 0;
        for x in b[p + 1..q].chunks_exact(3312) {
            let s = u16::from_le_bytes(x[..2].try_into().unwrap()) as usize;
            add(&mut legacy, s, n);
            assert_eq!(x[2], 1);
            let d = &b"ARQ_VOTE_V1"[..];
            let m = [
                d,
                &CHAIN,
                &SET[epoch],
                &b[19..35],
                &[2],
                &x[..2],
                &[1],
                &block,
            ]
            .concat();
            assert!(
                self.0[s].0.verify(&m, x[3..].try_into().unwrap(), d),
                "precommit {h} seat {s}"
            );
        }
        if h == 4 {
            assert_eq!(parent, FIRST[2]);
        }
        if h == 79124 {
            assert_eq!(root, SWITCH);
        }
        if h == 79125 {
            assert_eq!(parent, SWITCH);
        }
        if h == 100000 {
            assert_eq!(root, TIP);
        }
        Row {
            parent,
            root,
            legacy,
            cat,
        }
    }
}
pub struct Row {
    pub parent: Id,
    pub root: Id,
    pub legacy: u16,
    pub cat: u16,
}

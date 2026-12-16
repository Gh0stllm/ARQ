use bincode::Options;
use risc0_zkvm::{default_executor, default_prover, ExecutorEnv, ProverOpts, Receipt};
use sha2::{Digest, Sha256};
use std::{env, fs, io::Write, path::Path, time::Instant};
include!(concat!(env!("OUT_DIR"), "/methods.rs"));
fn verify(raw: &[u8], expected: &Journal) -> Receipt {
    assert!(raw.len() <= 5000000);
    let r: Receipt = bincode::DefaultOptions::new()
        .with_fixint_encoding()
        .with_limit(5000000)
        .reject_trailing_bytes()
        .deserialize(raw)
        .unwrap();
    r.inner.succinct().unwrap();
    r.verify(AHP_FIVE_CHECK_ID).unwrap();
    assert_eq!(r.journal.bytes, bytes(expected));
    r
}
include!("layout.rs");
fn bytes(x: &[u32]) -> Vec<u8> {
    x.iter().flat_map(|x| x.to_le_bytes()).collect()
}
fn digest(x: &[u32]) -> [u32; 8] {
    words(&Sha256::digest(bytes(x)))
}
struct Index {
    idx: Vec<u8>,
    rows: Vec<u8>,
}
impl Index {
    fn new(p: &Path) -> Self {
        let idx = fs::read(p.join("index.bin")).unwrap();
        let rows = fs::read(p.join("checked.rows")).unwrap();
        assert_eq!(
            format!("{:x}", Sha256::digest(&idx)),
            "a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e"
        );
        assert_eq!(
            format!("{:x}", Sha256::digest(&rows)),
            "a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4"
        );
        Self { idx, rows }
    }
    fn expected(&self, l: u32, r: u32) -> Journal {
        assert!(1 <= l && l <= r && r <= 100000);
        if l != r {
            let mid = (l + r) / 2;
            return join(self.expected(l, mid), self.expected(mid + 1, r));
        }
        let i = l as usize - 1;
        let x = &self.idx[40 * i..40 * i + 40];
        let y = &self.rows[72 * i..72 * i + 72];
        assert_eq!(x[..4], l.to_le_bytes());
        assert_eq!(y[..4], l.to_le_bytes());
        leaf(
            AHP_FIVE_CHECK_ID,
            l,
            u32::from_le_bytes(x[4..8].try_into().unwrap()),
            words(&x[8..]),
            words(&y[4..36]),
            words(&y[36..68]),
            u32::from_le_bytes(y[68..].try_into().unwrap()),
        )
    }
}
const ROOT: Journal = [
    3011244620, 3375243290, 3843549096, 2686083534, 3544944819, 177373015, 3701333614, 2021307865,
    1, 100000, 1281859816, 166740656, 3123488353, 3042639185, 299396945, 1976923825, 380797504,
    3032585323, 1611279396, 1113129152, 1983210141, 3052589597, 3602534019, 3813111814, 3021096972,
    3634528157, 491694, 486394, 4293098333, 2411863219, 1420030222, 2559490504, 2661962136,
    2281293628, 995983941, 3409471958,
];
fn main() {
    assert!(env::var_os("RISC0_DEV_MODE").is_none());
    let args: Vec<_> = env::args().collect();
    let dir = Path::new(&args[2]);
    assert_eq!(AHP_FIVE_CHECK_ID, ROOT[..8]);
    if args[1] == "verify-root" {
        assert_eq!(args.len(), 3);
        assert_eq!(AHP_FIVE_CHECK_ID, ROOT[..8]);
        assert!(fs::metadata(dir).unwrap().len() <= 5000000);
        verify(&fs::read(dir).unwrap(), &ROOT);
        println!("Verified historical certificates at heights 1 through 100000");
        return;
    }
    assert!(matches!(
        args[1].as_str(),
        "verify" | "plan" | "execute" | "prove"
    ));
    assert!(
        matches!(args.len(), 4 | 5)
            || (args.len() == 6
                && args[5] == "batch"
                && matches!(args[1].as_str(), "prove" | "execute"))
    );
    let index = Index::new(dir);
    let l: u32 = args[3].parse().unwrap();
    let r: u32 = args.get(4).map_or(l, |x| x.parse().unwrap());
    let expected = index.expected(l, r);
    if l == 1 && r == 100000 {
        assert_eq!(expected, ROOT);
    }
    println!(
        "image {:?} range {l}-{r} legacy {} paired {} root {:02x?}",
        AHP_FIVE_CHECK_ID,
        expected[26],
        expected[27],
        bytes(&expected[28..])
    );
    if args[1] == "plan" {
        return;
    }
    let path = |a, b| dir.join(format!("v13-{a}-{b}.stark"));
    let read = |a, b| {
        let p = path(a, b);
        assert!(fs::metadata(&p).unwrap().len() <= 5000000);
        verify(&fs::read(p).unwrap(), &index.expected(a, b))
    };
    if args[1] == "verify" {
        read(l, r);
        println!("verified {l}-{r}");
        return;
    }
    let mut b = ExecutorEnv::builder();
    b.segment_limit_po2(20).write_slice(&AHP_FIVE_CHECK_ID);
    let batch = l == r || args.get(5).map(String::as_str) == Some("batch");
    if batch {
        assert!(r - l + 1 <= MAX_BATCH);
        b.write_slice(&[l, r - l + 1]);
        for l in l..=r {
            let data = fs::read(dir.join(format!("{l}.commit"))).unwrap();
            let i = (l as usize - 1) * 40;
            assert_eq!(Sha256::digest(&data)[..], index.idx[i + 8..i + 40]);
            b.write_slice(&[data.len() as u32]);
            if l == 79125 {
                let t = fs::read(dir.join("transition.bin")).unwrap();
                assert_eq!(
                    format!("{:x}", Sha256::digest(&t)),
                    "9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31"
                );
                b.write_slice(&t[55310..]);
            }
            b.write_slice(&data);
        }
    } else {
        b.write_slice(&[0u32; 2]);
        let mid = (l + r) / 2;
        for (a, z) in [(l, mid), (mid + 1, r)] {
            let receipt = read(a, z);
            b.write_slice(&receipt.journal.bytes);
            b.add_assumption(receipt);
        }
    }
    let e = b.build().unwrap();
    let now = Instant::now();
    if args[1] == "execute" {
        let x = default_executor().execute(e, AHP_FIVE_CHECK_ELF).unwrap();
        assert_eq!(x.journal.bytes, bytes(&expected));
        println!("cycles {} elapsed {:?}", x.cycles(), now.elapsed());
        return;
    }
    assert_eq!(args[1], "prove");
    assert_eq!(env::var("RISC0_PROVER").unwrap(), "local");
    let p = default_prover()
        .prove_with_opts(e, AHP_FIVE_CHECK_ELF, &ProverOpts::succinct())
        .unwrap();
    println!(
        "total cycles {} user cycles {} segments {}",
        p.stats.total_cycles, p.stats.user_cycles, p.stats.segments
    );
    let raw = bincode::serialize(&p.receipt).unwrap();
    verify(&raw, &expected);
    fs::File::create_new(path(l, r))
        .unwrap()
        .write_all(&raw)
        .unwrap();
    println!(
        "proved {l}-{r} bytes {} elapsed {:?}",
        raw.len(),
        now.elapsed()
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn boundaries() {
        let a = leaf([1; 8], 1, 100, [0; 8], [2; 8], [3; 8], 15);
        let b = leaf([1; 8], 2, 100, [0; 8], [3; 8], [4; 8], 15);
        let c = join(a, b);
        assert_eq!(&c[26..28], &[8, 0]);
        for i in [0, 8, 9, 10, 17] {
            let mut bad = b;
            bad[i] ^= 1;
            assert!(std::panic::catch_unwind(|| join(a, bad)).is_err());
        }
        assert!(std::panic::catch_unwind(|| join(b, a)).is_err());
        assert!(std::panic::catch_unwind(|| join(a, a)).is_err());
    }
}

#[test]
fn fused_matches_recursive() {
    let v: Vec<Journal> = (1..=8)
        .map(|h| leaf([7; 8], h, 40, [0; 8], [h; 8], [h + 1; 8], 0x000f000f))
        .collect();
    let x = fold(&v);
    assert_eq!(x, join(join(fold(&v[..2]), fold(&v[2..4])), fold(&v[4..])));
    assert_eq!(fold(&v[..3]), join(join(v[0], v[1]), v[2]));
    assert_eq!(&x[26..28], &[32, 32]);
    let mut broken = v.clone();
    broken[4][10] ^= 1;
    assert!(std::panic::catch_unwind(|| fold(&broken)).is_err());
    assert!(std::panic::catch_unwind(|| fold(&[])).is_err());
    assert!(std::panic::catch_unwind(|| fold(&[v[0]; 9])).is_err());
}

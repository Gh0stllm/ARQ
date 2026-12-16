mod audit;
mod ml;
mod slh;
use audit::*;
fn sha(b: &[u8]) -> Id {
    Sha256::digest(b).into()
}

use hex_literal::hex;
use rayon::prelude::*;
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{BufReader, Read, Write},
    path::Path,
    time::Instant,
};
const RAW: Id = hex!("63cccbf541c0f19615dbe169fa4cf7a904ef3b22669ab08e91c0fd2aa724549a");
const INDEX: Id = hex!("a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e");
fn main() {
    let a: Vec<_> = env::args().collect();
    let t = fs::read(&a[1]).unwrap();
    assert_eq!(
        sha(&t),
        hex!("9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31")
    );
    handover(&t[55310..]);
    let keys = Keys;
    println!("handoff authenticated: 4 releases and 12 acceptances");
    if a[2] == "sample" {
        for s in &a[3..] {
            let (n, p) = s.split_once(':').unwrap();
            let b = fs::read(p).unwrap();
            let r = keys.verify(n.parse().unwrap(), &b);
            let mut raw = Vec::new();
            raw.extend(n.parse::<u32>().unwrap().to_le_bytes());
            raw.extend(r.parent);
            raw.extend(r.root);
            raw.extend(r.legacy.to_le_bytes());
            raw.extend(r.cat.to_le_bytes());
            println!("{}", hex::encode(raw));
        }
        return;
    }
    assert_eq!(a[2], "audit");
    let base = Path::new(&a[3]);
    let index = fs::read(base.join("index.bin")).unwrap();
    assert_eq!(index.len(), 4000000);
    assert_eq!(sha(&index), INDEX);
    let mut raw = Sha256::new();
    let mut parent = START;
    let mut counts = [[0usize; 3]; 3];
    let mut result = Vec::new();
    let mut bytes = 0u64;
    let start = Instant::now();
    for first in (1..=100000usize).step_by(500) {
        let mut f = BufReader::new(File::open(base.join(first.to_string())).unwrap());
        let mut done = 0;
        while done < 500 {
            let mut batch = vec![];
            let mut size = 0;
            while done < 500 && size < 67108864 && batch.len() < 160 {
                let h = first + done;
                let mut word = || {
                    let mut x = [0; 4];
                    f.read_exact(&mut x).unwrap();
                    u32::from_le_bytes(x) as usize
                };
                assert_eq!(word(), h);
                let j = word();
                let n = word();
                assert!(j <= 4000000 && (40..=37000000).contains(&n));
                let mut b = vec![0u8; n];
                std::io::copy(&mut f.by_ref().take(j as u64), &mut std::io::sink()).unwrap();
                f.read_exact(&mut b).unwrap();
                let row = &index[(h - 1) * 40..h * 40];
                assert_eq!(row[..4], (h as u32).to_le_bytes());
                assert_eq!(row[4..8], (n as u32).to_le_bytes());
                assert_eq!(sha(&b), row[8..]);
                raw.update(&b);
                bytes += n as u64;
                batch.push((h, b));
                size += n;
                done += 1;
            }
            let rows: Vec<_> = batch
                .par_iter()
                .map(|(h, b)| keys.verify(*h as u64, b))
                .collect();
            for ((h, _), row) in batch.iter().zip(rows) {
                assert_eq!(row.parent, parent, "broken link {h}");
                parent = row.root;
                let c = &mut counts[if *h <= 3 {
                    0
                } else if *h < 79125 {
                    1
                } else {
                    2
                }];
                c[0] += 1;
                c[1] += row.legacy.count_ones() as usize;
                c[2] += row.cat.count_ones() as usize;
                result.extend((*h as u32).to_le_bytes());
                result.extend(row.parent);
                result.extend(row.root);
                result.extend(row.legacy.to_le_bytes());
                result.extend(row.cat.to_le_bytes());
            }
        }
        assert_eq!(f.read(&mut [0]).unwrap(), 0);
        if first == 1 || first % 2500 == 2001 {
            println!(
                "{} {:?} {:.2}s",
                first + 499,
                counts,
                start.elapsed().as_secs_f64()
            );
            std::io::stdout().flush().unwrap();
        }
    }
    assert_eq!(bytes, 25672510034);
    assert_eq!(Id::from(raw.finalize()), RAW);
    assert_eq!(parent, TIP);
    assert_eq!(counts.map(|x| x[0]), [3, 79121, 20876]);
    assert_eq!(counts[0][2], 0);
    println!(
        "NATIVE ONLY. historical={counts:?} full_category5=false output={}",
        hex::encode(sha(&result))
    );
    assert_eq!(
        sha(&result),
        hex!("a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4")
    );
    File::create_new(&a[4]).unwrap().write_all(&result).unwrap();
}
#[test]
fn reject_corruption() {
    use std::panic::catch_unwind;
    let p = env::var("HELIX_SAMPLE").unwrap();
    let t = fs::read(Path::new(&p).join("transition.bin")).unwrap();
    let sig = &t[55310..];
    handover(sig);
    for i in [0, 1, 3310, 7937, sig.len() - 1] {
        let mut z = sig.to_vec();
        z[i] ^= 1;
        assert!(catch_unwind(|| handover(&z)).is_err());
    }
    let b = fs::read(Path::new(&p).join("100000.commit")).unwrap();
    Keys.verify(100000, &b);
    let k = 39 + u32::from_le_bytes(b[35..39].try_into().unwrap()) as usize;
    let q = k + 2 + 3312 * b[k] as usize;
    for i in [
        19,
        27,
        39,
        k,
        k + 4,
        k + 3312,
        q + 202,
        q + 203,
        q + 4830,
        q + 4830 + 10592,
        b.len() - 1,
    ] {
        let mut z = b.clone();
        z[i] ^= 1;
        assert!(
            catch_unwind(|| Keys.verify(100000, &z)).is_err(),
            "offset {i}"
        );
    }
    let mut z = b.clone();
    z.copy_within(q..q + 34622, q + 34622);
    assert!(catch_unwind(|| Keys.verify(100000, &z)).is_err());
}

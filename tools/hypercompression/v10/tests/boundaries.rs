use helix_ten::{sha, Keys};
use std::{env, fs, panic::catch_unwind, path::PathBuf};
fn args() -> (Vec<u8>, PathBuf) {
    let dir = PathBuf::from(
        env::var_os("HELIX_TRANSITION").expect("set HELIX_TRANSITION to public transition.bin"),
    );
    (
        fs::read(dir).unwrap(),
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../evidence"),
    )
}
#[test]
fn both_sides() {
    let (t, d) = args();
    let k = Keys::load(&t);
    let b = |h| fs::read(d.join(format!("{h}.commit"))).unwrap();
    let x = k.verify(79124, &b(79124));
    let y = k.verify(79125, &b(79125));
    assert_eq!(x.root, y.parent);
    assert_eq!(x.cat.count_ones(), 4);
    assert_eq!(y.cat.count_ones(), 8);
    let a = b(79125);
    let p = 39 + u32::from_le_bytes(a[35..39].try_into().unwrap()) as usize;
    let q = p + 2 + 3312 * a[p] as usize;
    for i in [
        18,
        19,
        27,
        39,
        p,
        p + 3,
        q - 1,
        q + 49,
        q + 97,
        q + 202,
        q + 203,
        q + 4830,
        a.len() - 1,
    ] {
        let mut z = a.clone();
        z[i] ^= 1;
        assert!(catch_unwind(|| k.verify(79125, &z)).is_err(), "offset {i}");
    }
    let mut z = a.clone();
    z[q + 34622..q + 34622 * 2].copy_from_slice(&a[q..q + 34622]);
    assert!(catch_unwind(|| k.verify(79125, &z)).is_err());
    let mut z = a.clone();
    z.truncate(z.len() - 34622);
    z[q - 1] -= 1;
    assert!(catch_unwind(|| k.verify(79125, &z)).is_err());
    assert!(catch_unwind(|| k.verify(79124, &a)).is_err());
}
#[test]
fn bad_transition() {
    let (t, _) = args();
    assert_eq!(
        hex::encode(sha(&t)),
        "9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31"
    );
    for i in [
        0,
        23436,
        55308,
        55309,
        55310,
        55311,
        55310 + 3310,
        55310 + 3310 + 4627,
        t.len() - 1,
    ] {
        let mut z = t.clone();
        z[i] ^= 1;
        assert!(catch_unwind(|| Keys::load(&z)).is_err());
    }
}

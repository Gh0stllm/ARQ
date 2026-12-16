// A statement about index and mask records only. No signature validation here.
use risc0_zkvm::{
    guest::env,
    sha::{Impl, Sha256},
};
fn main() {
    let mut stage = [0u32];
    env::read_slice(&mut stage);
    let s = stage[0];
    assert!(s < 10);
    let mut idx = vec![0u32; 100000];
    let mut rows = vec![0u32; 180000];
    for page in idx.chunks_mut(4096).chain(rows.chunks_mut(4096)) {
        env::read_slice(page);
    }
    let mut total = 0u64;
    let mut prev = &rows[1..9];
    let mut legacy = 0;
    let mut dual = 0;
    for (i, (r, x)) in rows.chunks_exact(18).zip(idx.chunks_exact(10)).enumerate() {
        let h = s * 10000 + i as u32 + 1;
        assert_eq!(r[0], h);
        assert_eq!(x[0], h);
        assert!((40..=37000000).contains(&x[1]));
        total += x[1] as u64;
        assert_eq!(&r[1..9], prev);
        prev = &r[9..17];
        let (limit, min) = if h < 79125 { (16, 3) } else { (4096, 8) };
        let a = r[17] & 65535;
        let b = r[17] >> 16;
        assert!(a < limit && a.count_ones() >= min);
        if h <= 3 {
            assert_eq!(b, 0)
        } else {
            assert!(b < limit && b.count_ones() >= min)
        }
        legacy += a.count_ones();
        dual += b.count_ones();
    }
    env::commit_slice(&[
        0x41514c48u32,
        10,
        s,
        legacy,
        dual,
        total as u32,
        (total >> 32) as u32,
    ]);
    env::commit_slice(&rows[1..9]);
    env::commit_slice(prev);
    env::commit_slice(Impl::hash_words(&idx).as_bytes());
    env::commit_slice(Impl::hash_words(&rows).as_bytes());
}

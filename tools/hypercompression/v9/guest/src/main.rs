// Only proves ordered index coverage. No voting or execution claims.
use risc0_zkvm::{
    guest::env,
    sha::{Impl, Sha256},
};
fn main() {
    let mut id = [0u32; 8];
    let mut stage = [0u32; 1];
    env::read_slice(&mut id);
    env::read_slice(&mut stage);
    let s = stage[0];
    assert!(s < 2);
    let mut last = [0u32; 22];
    if s == 1 {
        env::read_slice(&mut last);
        assert_eq!(last[..8], id);
        assert_eq!(last[8..12], [0x39494c48, 1, 50000, 0]);
        env::verify(id, &last).unwrap();
    }
    let mut rows = vec![0u32; 500000];
    for page in rows.chunks_mut(4096) {
        env::read_slice(page);
    }
    let mut total = last[12] as u64 + ((last[13] as u64) << 32);
    for (i, row) in rows.chunks_exact(10).enumerate() {
        assert_eq!(row[0], 50000 * s + i as u32 + 1);
        assert!((40..=37000000).contains(&row[1]));
        assert!(row[2..].iter().any(|x| *x != 0));
        total += row[1] as u64;
    }
    let mut link = [0u32; 16];
    link[..8].copy_from_slice(&last[14..]);
    link[8..].copy_from_slice(Impl::hash_words(&rows).as_words());
    env::commit_slice(&id);
    env::commit_slice(&[
        0x39494c48u32,
        1,
        50000 * (s + 1),
        0,
        total as u32,
        (total >> 32) as u32,
    ]);
    env::commit_slice(Impl::hash_words(&link).as_bytes());
}

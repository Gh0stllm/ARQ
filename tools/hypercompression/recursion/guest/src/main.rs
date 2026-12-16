//! Ordered, native-audited certificate projections. No signature check inside this guest.
use risc0_zkvm::guest::env;
use risc0_zkvm::sha::{Impl, Sha256};

fn main() {
    // 128 bytes per block. Fixed, public range. Read in bounded chunks.
    let mut rows = vec![0u32; 9600 * 32];
    for buf in rows.chunks_mut(32 * 128) {
        env::read_slice(buf);
    }
    let mut prior = [0u32; 8];
    let mut total = 0u32;
    for (i, row) in rows.chunks_exact(32).enumerate() {
        assert_eq!(row[0], 95515 + i as u32);
        let mask = row[1];
        assert!(mask < 4096 && mask.count_ones() >= 8);
        total += mask.count_ones();
        if i > 0 {
            assert_eq!(row[2..10], prior);
        }
        prior.copy_from_slice(&row[10..18]);
        // 18..26 is the native commit digest. 26..32 is reserved.
        assert!(row[26..32].iter().all(|v| *v == 0));
    }
    env::commit_slice(b"ARQ-AHP2-STARK01");
    env::commit_slice(Impl::hash_words(&rows).as_bytes());
    env::commit_slice(&rows[2..10]);
    env::commit_slice(&prior);
    env::commit_slice(&[total]);
}

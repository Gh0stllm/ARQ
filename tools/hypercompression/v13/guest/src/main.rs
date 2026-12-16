use risc0_zkvm::{
    guest::env,
    sha::{Impl, Sha256},
};
mod audit;
mod ml;
mod slh;
fn digest(w: &[u32]) -> [u32; 8] {
    Impl::hash_words(w).as_words().try_into().unwrap()
}
include!("layout.rs");
fn main() {
    let mut id = [0u32; 8];
    env::read_slice(&mut id);
    let mut args = [0u32; 2];
    env::read_slice(&mut args);
    let [h, count] = args;
    if h == 0 {
        assert_eq!(count, 0);
        let mut children = [[0u32; 36]; 2];
        for c in &mut children {
            env::read_slice(c);
            assert_eq!(&c[..8], &id);
            env::verify(id, &*c).unwrap();
        }
        env::commit_slice(&join(children[0], children[1]));
        return;
    }
    assert!((1..=MAX_BATCH).contains(&count));
    assert!(h <= 100000 && h + count - 1 <= 100000);
    let mut batch = Vec::new();
    for height in h..h + count {
        batch.push(cert(id, height));
    }
    env::commit_slice(&fold(&batch));
}
fn cert(id: [u32; 8], h: u32) -> Journal {
    let mut size = [0u32];
    env::read_slice(&mut size);
    let n = size[0];
    assert!(h <= 100000 && (40..=37000000).contains(&n));
    if h == 79125 {
        let mut sig = vec![0u8; 16 * 37729];
        env::read_slice(&mut sig);
        assert_eq!(
            Impl::hash_bytes(&sig).as_bytes(),
            hex_literal::hex!("a21dc1226d5ec237d560fd27f01df4eb2855061a8b3c56e07d82ddbdc6067de2")
        );
        audit::handover(&sig);
    }
    let mut body = vec![0u8; n as usize];
    env::read_slice(&mut body);
    let row = audit::Keys.verify(h as u64, &body);
    let x = leaf(
        id,
        h,
        n,
        words(Impl::hash_bytes(&body).as_bytes()),
        words(&row.parent),
        words(&row.root),
        row.legacy as u32 | ((row.cat as u32) << 16),
    );
    x
}

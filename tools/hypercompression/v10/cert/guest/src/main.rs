use risc0_zkvm::{
    guest::env,
    sha::{Impl, Sha256 as GuestHash},
};
mod audit {
    include!("audit.rs");
    impl Keys {
        pub fn pinned(raw: &[u8]) -> Self {
            assert_eq!(raw.len(), 55308);
            let (old, new) = raw.split_at(23436);
            let mut seats = Vec::new();
            for (k, t) in old.chunks_exact(1953).zip(new.chunks_exact(2656)) {
                seats.push(Seat(
                    legacy::PublicKey::try_from_bytes(k[1..].try_into().unwrap()).unwrap(),
                    ml::PublicKey::try_from_bytes(t[..2592].try_into().unwrap()).unwrap(),
                    slh::PublicKey::try_from_bytes(t[2592..].try_into().unwrap()).unwrap(),
                ));
            }
            Self(seats)
        }
    }
}
fn main() {
    let mut args = [0u32; 2];
    env::read_slice(&mut args);
    let [h, len] = args;
    assert!((40..=37000000).contains(&len));
    let mut roster = vec![0u8; 55308];
    env::read_slice(&mut roster);
    assert_eq!(
        Impl::hash_bytes(&roster).as_bytes(),
        hex_literal::hex!("3609dd2a0906ff21f75fc6b0771af7c35fc3e3a5d0bbc520851683c34fd4ff6b")
    );
    let mut body = vec![0u8; len as usize];
    env::read_slice(&mut body);
    let r = audit::Keys::pinned(&roster).verify(h as u64, &body);
    env::commit_slice(&args);
    env::commit_slice(Impl::hash_bytes(&body).as_bytes());
    env::commit_slice(&r.parent);
    env::commit_slice(&r.root);
    env::commit_slice(&[r.legacy, r.cat]);
}

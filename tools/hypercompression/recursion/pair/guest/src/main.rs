use fips204::{
    ml_dsa_87::PublicKey as Ml,
    traits::{SerDes as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_256s::PublicKey as Slh,
    traits::{SerDes as _, Verifier as _},
};
use hex_literal::hex;
use risc0_zkvm::{
    guest::env,
    sha::{Impl, Sha256},
};
use sha3::{Digest, Sha3_256};

fn main() {
    let mut data = vec![0u8; 31872 + 34622 + 2];
    env::read_slice(&mut data);
    let (keys, record) = data.split_at(31872);
    assert_eq!(record[34622..], [0, 0]);
    let msg = &record[..203];
    let ctx = b"ARQ_CAT5_BLOCK_V1";
    assert_eq!(&msg[..17], ctx);
    assert_eq!(
        msg[17..49],
        hex!("72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f")
    );
    let roster = Sha3_256::new()
        .chain_update(b"ARQ_CAT5_ROSTER_V1")
        .chain_update(&msg[17..49])
        .chain_update(keys)
        .finalize();
    assert_eq!(
        roster[..],
        hex!("8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6")
    );
    assert_eq!(msg[49..81], roster[..]);
    let h = u64::from_le_bytes(msg[81..89].try_into().unwrap());
    assert!((95515..=105114).contains(&h));
    assert_eq!(msg[89..97], [0; 8]);
    assert!(msg[201] <= 1 && msg[202] < 12);
    let off = msg[202] as usize * 2656;
    let ml = Ml::try_from_bytes(keys[off..off + 2592].try_into().unwrap()).unwrap();
    let slh = Slh::try_from_bytes(keys[off + 2592..off + 2656].try_into().unwrap()).unwrap();
    assert!(ml.verify(msg, record[203..4830].try_into().unwrap(), ctx));
    assert!(slh.verify(msg, record[4830..34622].try_into().unwrap(), ctx));
    env::commit_slice(b"ARQ-PAIR-CHECK01");
    env::commit_slice(Impl::hash_bytes(&data).as_bytes());
}

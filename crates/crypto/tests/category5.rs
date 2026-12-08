//! Experimental checkpoint signing profile. No mainnet key or wire tags are used.
use fips204::{
    ml_dsa_87 as ml,
    traits::{Signer as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_256s as slh,
    traits::{Signer as _, Verifier as _},
};

const DOMAIN: &[u8] = b"ARQ_RESEARCH_CHECKPOINT_CAT5_V1";

#[test]
fn both_category_five_signatures_bind_the_same_checkpoint() {
    let (ml_pk, ml_sk) = ml::try_keygen().unwrap();
    let (slh_pk, slh_sk) = slh::try_keygen().unwrap();
    let mut statement = Vec::new();
    statement.extend_from_slice(&[1; 32]); // research chain
    statement.extend_from_slice(&[2; 32]); // committee
    statement.extend_from_slice(&42u64.to_le_bytes());
    statement.extend_from_slice(&[3; 48]); // mined block digest
    statement.extend_from_slice(&[4; 32]); // state root
    statement.extend_from_slice(&0u16.to_le_bytes()); // validator seat

    let ml_sig = ml_sk.try_sign(&statement, DOMAIN).unwrap();
    let slh_sig = slh_sk.try_sign(&statement, DOMAIN, true).unwrap();
    let verifies =
        |message: &[u8], context: &[u8], a: &[u8; ml::SIG_LEN], b: &[u8; slh::SIG_LEN]| {
            ml_pk.verify(message, a, context) && slh_pk.verify(message, b, context)
        };
    assert!(verifies(&statement, DOMAIN, &ml_sig, &slh_sig));
    let mut bad_ml = ml_sig;
    bad_ml[0] ^= 1;
    assert!(!verifies(&statement, DOMAIN, &bad_ml, &slh_sig));
    let mut bad_slh = slh_sig;
    bad_slh[0] ^= 1;
    assert!(!verifies(&statement, DOMAIN, &ml_sig, &bad_slh));
    assert!(!verifies(&statement, b"ARQ_TX_V1", &ml_sig, &slh_sig));
    statement[72] ^= 1; // change only the mined block
    assert!(!verifies(&statement, DOMAIN, &ml_sig, &slh_sig));

    let per_seat = ml_sig.len() + slh_sig.len();
    println!(
        "Signature bytes per seat: {per_seat}. Three seats: {}.",
        3 * per_seat
    );
}

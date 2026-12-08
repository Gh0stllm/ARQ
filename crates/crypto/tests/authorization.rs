use arq_crypto::{Keys, verify};
use arq_types::{ROTATE_DOMAIN, Scheme, Signatures, TX_DOMAIN};
use fips204::{
    ml_dsa_65 as ml,
    traits::{KeyGen as _, SerDes as _},
};
use fips205::{
    slh_dsa_shake_192s as slh,
    traits::{KeyGen as _, SerDes as _},
};

#[test]
fn published_fips204_keygen_case_26() {
    let v = include_bytes!("vectors/ML-DSA-65.bin");
    let (pk, sk) = ml::KG::keygen_from_seed(v[..32].try_into().unwrap());
    assert_eq!(&pk.into_bytes()[..], &v[32..1984]);
    assert_eq!(&sk.into_bytes()[..], &v[1984..]);
}
#[test]
fn published_fips205_keygen_case_51() {
    let v = include_bytes!("vectors/SLH-DSA-SHAKE-192s.bin");
    let (pk, sk) = slh::KG::keygen_from_seed::<24>(
        v[..24].try_into().unwrap(),
        v[24..48].try_into().unwrap(),
        v[48..72].try_into().unwrap(),
    );
    assert_eq!(&pk.into_bytes()[..], &v[72..120]);
    assert_eq!(&sk.into_bytes()[..], &v[120..]);
}
#[test]
fn policy_and_domain_separation() {
    for scheme in [Scheme::Ml, Scheme::Slh, Scheme::Both] {
        let k = Keys::generate(scheme).unwrap();
        let restored = Keys::import(&k.export()).unwrap();
        assert_eq!(restored.policy(), k.policy());
        let p = k.policy();
        let s = restored.sign(b"abc", TX_DOMAIN).unwrap();
        verify(&p, b"abc", TX_DOMAIN, &s).unwrap();
        assert!(verify(&p, b"abd", TX_DOMAIN, &s).is_err());
        assert!(verify(&p, b"abc", ROTATE_DOMAIN, &s).is_err());
        assert!(
            verify(
                &Keys::generate(scheme).unwrap().policy(),
                b"abc",
                TX_DOMAIN,
                &s
            )
            .is_err()
        );
        if scheme == Scheme::Both {
            let (ml, slh) = s.parts();
            for (offset, algo, sig) in [(0, Scheme::Ml, ml), (ml.len(), Scheme::Slh, slh)] {
                assert!(
                    verify(
                        &p,
                        b"abc",
                        TX_DOMAIN,
                        &Signatures::new(algo, sig.to_vec()).unwrap()
                    )
                    .is_err()
                );
                let mut damaged = [ml, slh].concat();
                damaged[offset] ^= 1;
                assert!(
                    verify(
                        &p,
                        b"abc",
                        TX_DOMAIN,
                        &Signatures::new(Scheme::Both, damaged).unwrap()
                    )
                    .is_err()
                );
            }
        }
    }
}

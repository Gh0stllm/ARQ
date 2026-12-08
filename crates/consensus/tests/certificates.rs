use arq_consensus::certificates::{signer::Journal, *};
use arq_crypto::Keys;
use arq_types::Scheme;
use std::fs;

#[test]
fn quorum_binds_each_vote_to_weight_set_and_slot() {
    let keys: Vec<_> = (0..4)
        .map(|_| Keys::generate(Scheme::Ml).unwrap())
        .collect();
    let c = Committee::new(
        keys.iter()
            .zip([2, 2, 1, 1])
            .map(|(k, w)| (k.policy(), w))
            .collect(),
    )
    .unwrap();
    let b = Ballot {
        chain: [1; 32],
        set: c.id(),
        height: 1,
        round: 0,
        phase: Phase::Precommit,
        block: Some([1; 32]),
    };
    let votes: Vec<_> = keys
        .iter()
        .enumerate()
        .map(|(i, k)| Attestation {
            voter: i as u16,
            signature: k.sign(&b.bytes(i as u16), DOMAIN).unwrap(),
        })
        .collect();
    assert!(c.quorum(&b, &votes[..2]).is_err());
    c.quorum(&b, &votes[..3]).unwrap();
    assert!(
        c.quorum(&b, &[votes[0].clone(), votes[0].clone(), votes[1].clone()])
            .is_err()
    );
    let mut conflicting = b.clone();
    conflicting.block = None;
    assert!(c.quorum(&conflicting, &votes).is_err());
    let nv = Attestation {
        voter: 0,
        signature: keys[0].sign(&conflicting.bytes(0), DOMAIN).unwrap(),
    };
    c.equivocation(&b, &votes[0], &conflicting, &nv).unwrap();
    assert!(c.equivocation(&b, &votes[0], &b, &votes[0]).is_err());
    conflicting.height += 1;
    assert!(c.equivocation(&b, &votes[0], &conflicting, &nv).is_err());
}
#[test]
fn signer_recovers_and_refuses_conflicts_stale_slots_and_damaged_state() {
    let k = Keys::generate(Scheme::Ml).unwrap();
    let p = k.policy();
    let c = Committee::new(vec![(p.clone(), 1)]).unwrap();
    let dir = std::env::temp_dir().join(format!("arq-signer-{:x?}", p.address()));
    let chain = [2; 32];
    let mut j = Journal::create(&dir, chain, &p).unwrap();
    assert!(Journal::open(&dir, chain, &p).is_err());
    let mut b = Ballot {
        chain,
        set: c.id(),
        height: 2,
        round: 1,
        phase: Phase::Prevote,
        block: None,
    };
    j.sign(&c, 0, &k, &b).unwrap();
    drop(j);
    let mut j = Journal::open(&dir, chain, &p).unwrap();
    let v = j.sign(&c, 0, &k, &b).unwrap();
    c.quorum(&b, &[v]).unwrap();
    b.block = Some([9; 32]);
    assert!(j.sign(&c, 0, &k, &b).is_err());
    b.round = 0;
    assert!(j.sign(&c, 0, &k, &b).is_err());
    b.round = 2;
    j.sign(&c, 0, &k, &b).unwrap();
    drop(j);
    assert!(Journal::open(&dir, [9; 32], &p).is_err());
    fs::write(dir.join("decision"), b"broken").unwrap();
    assert!(Journal::open(&dir, chain, &p).is_err());
    assert!(Journal::create(&dir, chain, &p).is_err());
    fs::remove_dir_all(dir).unwrap();
}

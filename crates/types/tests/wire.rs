use arq_types::*;
fn signature() -> Signatures {
    Signatures::new(Scheme::Ml, vec![0; 3309]).unwrap()
}
fn transfer() -> Transaction {
    Transaction {
        chain: [17; 32],
        sender: [34; 32],
        nonce: 3,
        policy_version: 4,
        expiry: 5,
        gas_limit: 6000,
        max_fee_per_gas: 7,
        action: Action::Transfer([51; 32], 123),
    }
}
#[test]
fn independent_transfer_vector_and_malformed_inputs() {
    let tx = transfer();
    assert_eq!(
        tx.encode().unwrap(),
        include_bytes!("vectors/transfer-v1.bin")
    );
    let env = Envelope {
        tx,
        auth: signature(),
    };
    let b = env.encode().unwrap();
    assert_eq!(b.len(), 3473);
    assert_eq!(Envelope::decode(&b).unwrap(), env);
    for end in 0..b.len() {
        assert!(Envelope::decode(&b[..end]).is_err());
    }
    for index in [0, 114, 163] {
        let mut bad = b.clone();
        bad[index] = 254;
        assert!(Envelope::decode(&bad).is_err());
    }
    let mut trailing = b;
    trailing.push(0);
    assert!(Envelope::decode(&trailing).is_err());
}
#[test]
fn roundtrip_all_action_tags_and_bound_lengths() {
    let p = Policy::new(Scheme::Ml, vec![2; 1952]).unwrap();
    let q = Policy::new(Scheme::Ml, vec![3; 1952]).unwrap();
    let actions = [
        Action::Register(p.clone()),
        transfer().action,
        Action::Deploy {
            code: vec![1; MAX_CODE],
            args: vec![0; MAX_ARGS],
            salt: [0; 32],
        },
        Action::Call {
            contract: [1; 32],
            value: 23,
            args: vec![],
        },
        Action::Rotate(p.clone(), signature()),
        Action::Bond {
            identity: p,
            consensus: q,
            amount: 1,
            identity_proof: signature(),
            consensus_proof: signature(),
        },
        Action::Unbond(2),
        Action::Evidence(vec![1, 2]),
    ];
    for action in actions {
        let env = Envelope {
            tx: Transaction {
                action,
                ..transfer()
            },
            auth: signature(),
        };
        assert_eq!(Envelope::decode(&env.encode().unwrap()).unwrap(), env);
    }
    let mut b = transfer().encode().unwrap();
    b.truncate(114);
    b.push(2);
    b.extend(u32::MAX.to_le_bytes());
    assert!(Envelope::decode(&b).is_err());
    let env = Envelope {
        tx: Transaction {
            action: Action::Evidence(vec![0; MAX_ARGS + 1]),
            ..transfer()
        },
        auth: signature(),
    };
    assert!(env.encode().is_err());
}

use arq_consensus::{certificates::*, round::*};
use arq_crypto::Keys;
use arq_state::Ledger;
use arq_types::{Action, Envelope, Id, Scheme, TX_DOMAIN, Transaction, hash};

fn setup() -> (Vec<Keys>, Committee) {
    let keys: Vec<_> = (0..4)
        .map(|_| Keys::generate(Scheme::Ml).unwrap())
        .collect();
    let committee = Committee::new(keys.iter().map(|k| (k.policy(), 1)).collect()).unwrap();
    (keys, committee)
}
fn vote(key: &Keys, index: usize, ballot: &Ballot) -> Attestation {
    Attestation {
        voter: index as u16,
        signature: key.sign(&ballot.bytes(index as u16), DOMAIN).unwrap(),
    }
}
fn certificate(
    keys: &[Keys],
    chain: Id,
    set: Id,
    round: u64,
    phase: Phase,
    block: Id,
) -> Certificate {
    let ballot = Ballot {
        chain,
        set,
        height: 1,
        round,
        phase,
        block: Some(block),
    };
    let votes = keys
        .iter()
        .take(3)
        .enumerate()
        .map(|(i, k)| vote(k, i, &ballot))
        .collect();
    Certificate { ballot, votes }
}

#[test]
fn four_replicas_execute_then_finalize_with_delayed_precommits() {
    let (keys, c) = setup();
    let user = Keys::generate(Scheme::Ml).unwrap();
    let account = user.policy().address();
    let genesis = Ledger::genesis([1; 32], &[(account, 1_000_000)]).unwrap();
    let chain = genesis.chain();
    let tx = Transaction {
        chain,
        sender: account,
        nonce: 0,
        policy_version: 0,
        expiry: 1,
        gas_limit: 20_000,
        max_fee_per_gas: 1,
        action: Action::Register(user.policy()),
    };
    let env = Envelope {
        auth: user.sign(&tx.signing_input().unwrap(), TX_DOMAIN).unwrap(),
        tx,
    };
    let wire = env.encode().unwrap();
    let mut nodes: Vec<_> = (0..4).map(|_| RoundState::new(&c, chain, 1)).collect();
    let mut blocks = vec![];
    for node in &mut nodes {
        let mut replica = genesis.clone();
        let receipt = replica.apply(&Envelope::decode(&wire).unwrap()).unwrap();
        let id = hash(&[
            b"ARQ_SIM_BLOCK_V1",
            &genesis.root(),
            &receipt.tx_id,
            &receipt.root,
        ]);
        node.validated(id);
        blocks.push(id);
    }
    let block = blocks[0];
    assert!(blocks.iter().all(|b| *b == block));
    let prop =
        Proposal::sign(&keys[nodes[0].proposer()], chain, c.id(), 1, 0, block, None).unwrap();
    let mut prev = Certificate {
        ballot: nodes[0].prevote(Some(&prop)).unwrap(),
        votes: vec![],
    };
    for (i, n) in nodes.iter_mut().enumerate() {
        let ballot = n.prevote(Some(&prop)).unwrap();
        prev.votes.push(vote(&keys[i], i, &ballot));
    }
    let mut pc = Certificate {
        ballot: nodes[0].precommit(Some(&prev)).unwrap(),
        votes: vec![],
    };
    for (i, n) in nodes.iter_mut().enumerate() {
        let ballot = n.precommit(Some(&prev)).unwrap();
        pc.votes.push(vote(&keys[i], i, &ballot));
        assert_eq!(n.lock(), Some((0, block)));
    }
    pc.votes.truncate(3);
    let mut split = pc.clone();
    split.votes.truncate(2);
    for n in &mut nodes {
        assert!(n.commit(&split).is_err());
        n.timeout().unwrap();
        assert_eq!(n.commit(&pc).unwrap(), block);
        assert!(n.timeout().is_err());
    }
}

#[test]
fn wrong_proposer_invalid_block_and_unsupported_lock_change() {
    let (keys, c) = setup();
    let chain = [1; 32];
    let a = [10; 32];
    let b = [11; 32];
    let mut n = RoundState::new(&c, chain, 1);
    let bad = Proposal::sign(&keys[(n.proposer() + 1) % 4], chain, c.id(), 1, 0, a, None).unwrap();
    assert!(n.prevote(Some(&bad)).is_err());
    let prop = Proposal::sign(&keys[n.proposer()], chain, c.id(), 1, 0, a, None).unwrap();
    assert_eq!(n.prevote(Some(&prop)).unwrap().block, None);
    let qc = certificate(&keys, chain, c.id(), 0, Phase::Prevote, a);
    assert!(n.precommit(Some(&qc)).is_err());
    assert_eq!(n.lock(), None);
    n.validated(a);
    assert_eq!(n.precommit(Some(&qc)).unwrap().block, Some(a));
    n.timeout().unwrap();
    n.validated(b);
    let fresh = Proposal::sign(&keys[n.proposer()], chain, c.id(), 1, 1, b, None).unwrap();
    assert_eq!(n.prevote(Some(&fresh)).unwrap().block, None);
    n.precommit(None).unwrap();
    assert_eq!(n.lock(), Some((0, a)));
    let higher = certificate(&keys, chain, c.id(), 1, Phase::Prevote, b);
    n.observe_prevote_qc(&higher).unwrap();
    n.timeout().unwrap();
    let prop = Proposal::sign(&keys[n.proposer()], chain, c.id(), 1, 2, b, Some(higher)).unwrap();
    assert_eq!(n.prevote(Some(&prop)).unwrap().block, Some(b));
    let qc = certificate(&keys, chain, c.id(), 2, Phase::Prevote, b);
    n.precommit(Some(&qc)).unwrap();
    assert_eq!(n.lock(), Some((2, b)));
}
#[test]
fn repeated_voter_and_wrong_height_cannot_commit() {
    let (keys, c) = setup();
    let chain = [5; 32];
    let block = [4; 32];
    let mut n = RoundState::new(&c, chain, 1);
    n.validated(block);
    let mut qc = certificate(&keys, chain, c.id(), 0, Phase::Precommit, block);
    qc.votes = vec![qc.votes[0].clone(); 3];
    assert!(n.commit(&qc).is_err());
    let mut qc = certificate(&keys, chain, c.id(), 0, Phase::Precommit, block);
    qc.ballot.height = 2;
    assert!(n.commit(&qc).is_err());
}

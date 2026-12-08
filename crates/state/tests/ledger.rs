use arq_crypto::Keys;
use arq_state::{Ledger, disk::Store};
use arq_types::*;
use std::fs;

struct Fixture {
    k: Keys,
    id: Id,
    l: Ledger,
}
impl Fixture {
    fn new() -> Self {
        let k = Keys::generate(Scheme::Ml).unwrap();
        let id = k.policy().address();
        let l = Ledger::genesis([4; 32], &[(id, 1_000_000)]).unwrap();
        Self { k, id, l }
    }
    fn tx(&self, action: Action) -> Transaction {
        let a = self.l.account(&self.id).unwrap();
        Transaction {
            chain: self.l.chain(),
            sender: self.id,
            nonce: a.nonce,
            policy_version: a.version,
            expiry: 20,
            gas_limit: 50_000,
            max_fee_per_gas: 1,
            action,
        }
    }
    fn register(&mut self) {
        let e = signed(&self.k, self.tx(Action::Register(self.k.policy())));
        assert!(self.l.apply(&e).unwrap().success);
    }
}
fn signed(k: &Keys, tx: Transaction) -> Envelope {
    let auth = k.sign(&tx.signing_input().unwrap(), TX_DOMAIN).unwrap();
    Envelope { tx, auth }
}

#[test]
fn rotation_preserves_address_requires_both_proofs_and_invalidates_old_key() {
    let mut f = Fixture::new();
    f.register();
    let new = Keys::generate(Scheme::Both).unwrap();
    let p = new.policy();
    let mut tx = f.tx(Action::Register(p.clone()));
    tx.action = Action::Rotate(
        p.clone(),
        new.sign(&tx.rotation_input(&p), ROTATE_DOMAIN).unwrap(),
    );
    let mut changed = tx.clone();
    changed.expiry += 1;
    let before = f.l.root();
    assert!(f.l.apply(&signed(&f.k, changed)).is_err());
    assert_eq!(before, f.l.root());
    let e = signed(&f.k, tx);
    assert!(f.l.apply(&e).unwrap().success);
    assert!(f.l.apply(&e).is_err());
    let a = f.l.account(&f.id).unwrap();
    assert_eq!((a.nonce, a.version), (2, 1));
    assert_eq!(a.policy.as_ref(), Some(&p));
    let pay = f.tx(Action::Transfer([77; 32], 12345));
    assert!(f.l.apply(&signed(&f.k, pay.clone())).is_err());
    assert!(f.l.apply(&signed(&new, pay)).unwrap().success);
    assert_eq!(f.l.account(&[77; 32]).unwrap().balance, 12345);
}
#[test]
fn reserve_refund_execution_failure_and_conservation() {
    let mut f = Fixture::new();
    f.register();
    let first = f.l.account(&f.id).unwrap().clone();
    let fees = f.l.fees();
    let failed = signed(&f.k, f.tx(Action::Transfer([2; 32], first.balance)));
    let rec = f.l.apply(&failed).unwrap();
    assert!(!rec.success);
    let a = f.l.account(&f.id).unwrap();
    assert_eq!(a.balance + rec.gas as u128, first.balance);
    assert_eq!(a.nonce, first.nonce + 1);
    assert!(f.l.account(&[2; 32]).is_none());
    assert_eq!(f.l.fees(), fees + rec.gas as u128);
    let self_pay = signed(&f.k, f.tx(Action::Transfer(f.id, 1)));
    assert!(f.l.apply(&self_pay).unwrap().success);
    assert_eq!(f.l.account(&f.id).unwrap().balance + f.l.fees(), 1_000_000);
}
#[test]
fn invalid_transactions_never_modify_root() {
    let mut f = Fixture::new();
    f.register();
    let t = f.tx(Action::Transfer([3; 32], 1));
    let before = f.l.root();
    let mut cases = vec![];
    for i in 0..7 {
        let mut bad = t.clone();
        match i {
            0 => bad.chain = [0; 32],
            1 => bad.nonce += 1,
            2 => bad.expiry = 0,
            3 => bad.max_fee_per_gas = u128::MAX,
            4 => bad.gas_limit = 10,
            5 => bad.policy_version += 1,
            _ => bad.max_fee_per_gas = 0,
        };
        cases.push(bad);
    }
    for bad in cases {
        assert!(f.l.apply(&signed(&f.k, bad)).is_err());
        assert_eq!(f.l.root(), before);
    }
}
#[test]
fn atomic_snapshots_lock_recovery_and_integrity() {
    let f = Fixture::new();
    let dir = std::env::temp_dir().join(format!("arq-test-{:x?}", f.id));
    fs::create_dir(&dir).unwrap();
    let s = Store::open(&dir).unwrap();
    s.init(&f.l).unwrap();
    assert!(s.init(&f.l).is_err());
    assert!(Store::open(&dir).is_err());
    let tx = signed(&f.k, f.tx(Action::Register(f.k.policy())));
    let expected = s.submit(&tx).unwrap().root;
    assert!(s.submit(&tx).is_err());
    drop(s);
    fs::write(dir.join("snapshot.next"), b"incomplete").unwrap();
    let s = Store::open(&dir).unwrap();
    assert_eq!(s.load().unwrap().root(), expected);
    let path = dir.join("snapshot");
    let mut bytes = fs::read(&path).unwrap();
    let end = bytes.len() - 1;
    bytes[end] ^= 1;
    fs::write(path, bytes).unwrap();
    assert!(s.load().is_err());
    drop(s);
    fs::remove_dir_all(dir).unwrap();
}
#[test]
fn genesis_order_and_network_separation() {
    let entries = [([1; 32], 100), ([2; 32], 200)];
    let a = Ledger::genesis([0; 32], &entries).unwrap();
    let b = Ledger::genesis([0; 32], &[entries[1], entries[0]]).unwrap();
    assert_eq!(a.root(), b.root());
    assert_ne!(
        a.chain(),
        Ledger::genesis([1; 32], &entries).unwrap().chain()
    );
    assert!(Ledger::genesis([0; 32], &[entries[0], entries[0]]).is_err());
}

#[test]
fn signed_payment_settles_between_empty_blocks() {
    let mut f = Fixture::new();
    f.register();
    let to = [88; 32];
    let tx = signed(&f.k, f.tx(Action::Transfer(to, 1)));
    let balance = f.l.account(&f.id).unwrap().balance;
    let fees = f.l.fees();
    let empty = f.l.empty_body().unwrap();
    f.l.advance_empty(&empty).unwrap();
    let payment = f.l.apply(&tx).unwrap();
    assert!(payment.success);
    let next = f.l.empty_body().unwrap();
    f.l.advance_empty(&next).unwrap();
    assert_eq!(f.l.height(), 4);
    assert_eq!(f.l.account(&to).unwrap().balance, 1);
    assert_eq!(
        f.l.account(&f.id).unwrap().balance,
        balance - 1 - u128::from(payment.gas)
    );
    assert_eq!(f.l.fees(), fees + u128::from(payment.gas));
    assert!(f.l.apply(&tx).is_err());
}

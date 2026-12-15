//! One proved Robinhood deposit for the GH0ST pilot. The escrow is selected
//! by the historical mainnet receipt, never by a proposal.
use super::*;
use std::{
    path::{Path, PathBuf},
    process::Command,
};

pub const TAG: &[u8] = b"ARQ_GH0ST_DEPOSIT_V1";
pub(super) const MAINNET: &str = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f";
pub const RECEIVER: &str = "609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73";
const DESTINATION: &str = "8d6b11cfdf079e27c17e05cb7ea81235887691c6";

pub const FAST_ESCROW:[u8;20] = [0xda,0x36,0x9b,0x5a,0x21,0x09,0x44,0x1e,0x9d,0x74,0xd9,0xe9,0x09,0xc6,0x5d,0x0a,0x66,0x1e,0xe6,0x09];
// Set only in a release that has verified the deployed escrow and handover.
// No proposal, RPC data or environment variable can select a contract.
// Preserve the first instant escrow for historical replay and fee accounting.
const BOUND_ESCROW: [u8;20] = [0x06,0x74,0x9a,0x71,0x62,0xb0,0xde,0x81,0xff,0x6d,
                              0x28,0x46,0x6b,0x6f,0x58,0x42,0x87,0x78,0xa0,0x1a];
#[cfg(not(test))]
pub(super) const INSTANT_ROUTE: Option<([u8;20],u64)> = Some((BOUND_ESCROW, 86_998));
#[cfg(test)]
pub(super) const INSTANT_ROUTE: Option<([u8;20],u64)> = Some((BOUND_ESCROW, 8));
pub(super) const INSTANT_TAG: &[u8] = b"ARQ_INSTANT_ESCROW_V1";
pub(super) const SINGLE: u128 = 1_000_000_000;
pub(super) const CAPACITY: u128 = 10 * SINGLE;

// Robinhood mainnet deployment 138498227. A verified first deposit activates
// this route only after the predecessor holds fees alone. Until then its
// snapshot encoding, state commitment and historical limits remain unchanged.
pub(super) const ROLLING: [u8;20] = [0x83,0x27,0x02,0xba,0x2a,0x6f,0x58,0x4d,0xd1,0xfb,
    0xb8,0xc6,0x65,0x9b,0x76,0x6f,0xb1,0x92,0xa3,0x48];
pub(super) const ROLLING_TAG: &[u8] = b"ARQ_ROLLING_ESCROW_V1";
pub(super) const ROLLING_CAP:u128=8_000_000*SINGLE;
const DEPOSIT_MAX:u128=100_000*SINGLE;
#[cfg(test)]
const ROLLING_FLOOR:u64=9;
#[cfg(not(test))]
const ROLLING_FLOOR:u64=90_225;
pub(super) fn route_tag(address:[u8;20])->&'static [u8] {
    if address==ROLLING { ROLLING_TAG } else { INSTANT_TAG }
}
pub(super) fn single_limit(address:[u8;20])->u128 {
    if address==ROLLING { 10_000*SINGLE } else { SINGLE }
}
pub(super) fn require_drained(prior:&wrapped::FastReserve)->Result<()> {
    ensure!(prior.asset.escrow()==BOUND_ESCROW && prior.asset.supply==prior.asset.fees
        && prior.asset.balances.is_empty(),"unsettled predecessor balance");
    Ok(())
}
pub(super) fn instant_allowed(chain: Id, height: u64, escrow: [u8;20]) -> bool {
    hex::encode(chain)==MAINNET && ((escrow==ROLLING && height>=ROLLING_FLOOR) ||
        INSTANT_ROUTE.is_some_and(|(address,first)| address==escrow && first>4 && height>=first
            && address!=[0;20] && address!=FAST_ESCROW))
}

pub struct VerifiedDeposit {
    fast: Option<(Id,u128)>,
    id: Id,
    body_hash: Id,
    escrow: [u8; 20],
}

fn fixed<const N: usize>(s: &str) -> Result<[u8; N]> {
    let mut out = [0; N];
    hex::decode_to_slice(s, &mut out)?;
    Ok(out)
}

impl VerifiedDeposit {
    pub fn verify(body: &[u8], proofs: &Path) -> Result<Self> {
        let suffix=body.strip_prefix(TAG).context("invalid deposit tag")?;
        let (digest,fast,escrow)=if suffix.len()==101 && suffix[0]==3 {
            let allowed:[u8;20]=suffix[1..21].try_into()?;
            ensure!(allowed==ROLLING || allowed==BOUND_ESCROW, "wrong instant escrow");
            let receiver: Id = suffix[21..53].try_into()?;
            let units = u128::from_le_bytes(suffix[53..69].try_into()?);
            ensure!(units > 0 && units <= (if allowed==ROLLING { DEPOSIT_MAX } else { CAPACITY }) && receiver != [0;32], "invalid instant deposit");
            (&suffix[69..], Some((receiver,units)), allowed)
        } else if suffix.len()==81 && suffix[0]==2 {
            let receiver:Id=suffix[1..33].try_into()?;
            let units=u128::from_le_bytes(suffix[33..49].try_into()?);
            (&suffix[49..], Some((receiver,units)), FAST_ESCROW)
        } else {
            ensure!(suffix.len()==32,"invalid legacy proof digest");
            // Pinned by the original validator and the certified pilot deposit receipt.
            (suffix,None,fixed("a3ef5fe23a59ffcff0deca6f89ae3403058c7f44")?)
        };
        let digest = hex::encode(digest);
        let script = PathBuf::from(
            std::env::var_os("ARQ_FINALITY_DIR")
                .unwrap_or_else(|| "/opt/arq-chain/bridge/finality".into()),
        )
        .join("admit.mjs");
        let node = script.parent().context("missing verifier directory")?.join("node");
        let run = Command::new(node)
            .arg(script)
            .arg(proofs.join(format!("{digest}.json")))
            .arg(digest)
            .arg(format!("0x{}", hex::encode(escrow)))
            .args((suffix.len()==101).then_some("--instant"))
            .output()
            .context("could not run offline finality verifier")?;
        ensure!(
            run.status.success(),
            "deposit proof failed offline verification"
        );
        let output=std::str::from_utf8(&run.stdout)?;
        let id=if let Some((receiver,units))=fast {
            let fields:Vec<_>=output.split_whitespace().collect();
            ensure!(fields.len()==3 && fixed::<32>(fields[1])?==receiver && fields[2].parse::<u128>()?==units,"deposit fields differ from receipt");
            fixed(fields[0])?
        } else {fixed(output)?};
        ensure!(id != [0; 32], "empty deposit ID");
        Ok(Self {
            fast,
            id,
            body_hash: hash(&[body]),
            escrow,
        })
    }
}

impl Ledger {
    pub fn admit_deposit(&mut self, proof: &VerifiedDeposit) -> Result<Receipt> {
        ensure!(
            self.chain == fixed(MAINNET)? && self.height >= 4,
            "requires ARQ mainnet Category 5"
        );
        if let Some((receiver,units))=proof.fast {
            if proof.escrow != FAST_ESCROW {
                let next = self.height.checked_add(1).context("height overflow")?;
                ensure!(instant_allowed(self.chain, next, proof.escrow) && self.fast.is_some()
                    && self.wrapped.as_ref().is_some_and(|w| w.escrow()!=proof.escrow), "invalid instant epoch");
                ensure!(self.accounts.get(&receiver).is_none_or(|a|a.contract.is_none()), "contract receiver");
                #[cfg(not(feature="evm-mainnet"))]
                ensure!(!receiver.starts_with(b"ARQ-EVM-0001"), "EVM unavailable");
                #[cfg(feature="evm-mainnet")]
                {
                    if receiver.starts_with(arq_evm::live::PREFIX) {
                        let owner = &receiver[12..];
                        ensure!(owner != [0;20] && owner != proof.escrow &&
                            !(owner[..19] == [0x41,0x52,0x51,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0] &&
                              owner[19] >= 0xfc), "reserved EVM account");
                    }
                    if self.instant.is_none() {
                        let legacy = &self.fast.as_ref().context("missing legacy reserve")?.asset;
                        ensure!(!legacy.balances.iter().any(|(k,v)| k.starts_with(arq_evm::live::PREFIX) && *v != 0)
                            && !arq_evm::live::pending_return(&self.evm)?, "unresolved legacy EVM balance or return");
                    }
                }
                let rolling = proof.escrow == ROLLING;
                if rolling {
                    ensure!(units <= DEPOSIT_MAX && receiver.starts_with(b"ARQ-EVM-0001"),
                        "invalid rolling deposit");
                    ensure!(self.instant.is_some(), "missing predecessor");
                }
                let switching = self.instant.as_ref().is_some_and(|old| old.asset.escrow()!=proof.escrow);
                let mut route = if switching {
                    ensure!(rolling && self.retired_instant.is_none(), "retired route");
                    require_drained(self.instant.as_ref().context("missing predecessor")?)?;
                    #[cfg(feature="evm-mainnet")]
                    ensure!(!arq_evm::live::pending_return(&self.evm)?, "pending EVM return");
                    wrapped::FastReserve::for_escrow(ROLLING)
                } else {
                    self.instant.clone().unwrap_or_else(|| wrapped::FastReserve::for_escrow(proof.escrow))
                };
                route.credit(proof.id,receiver,units)?;
                ensure!(route.asset.supply <= if rolling { ROLLING_CAP } else { CAPACITY },"instant capacity");
                if switching { self.retired_instant=self.instant.take(); }
                self.instant = Some(route);
                self.height = next;
                return Ok(Receipt{height:next,tx_id:proof.body_hash,gas:0,success:true,root:self.root(),output:vec![],events:vec![],deployed:None});
            }
            ensure!(self.instant.is_none(), "retired escrow");
            ensure!(self.wrapped.is_some() && proof.escrow==FAST_ESCROW,"requires historical pilot");
            ensure!(self.accounts.get(&receiver).is_none_or(|a|a.contract.is_none()),"contract receiver");
            let next=self.height.checked_add(1).context("height overflow")?;
            let mut fast=self.fast.clone().unwrap_or_else(wrapped::FastReserve::new);
            fast.credit(proof.id,receiver,units)?;
            self.fast=Some(fast);self.height=next;
            return Ok(Receipt{height:next,tx_id:proof.body_hash,gas:0,success:true,root:self.root(),output:vec![],events:vec![],deployed:None});
        }
        ensure!(self.wrapped.is_none(), "pilot deposit already credited");
        let receiver = fixed(RECEIVER)?;
        ensure!(
            self.accounts
                .get(&receiver)
                .is_some_and(|a| a.contract.is_none()),
            "invalid operating wallet"
        );
        let next = self.height.checked_add(1).context("height exhausted")?;
        let wrapped =
            wrapped::Wrapped::pilot(proof.escrow, fixed(DESTINATION)?, proof.id, receiver);
        self.wrapped = Some(wrapped);
        self.height = next;
        Ok(Receipt {
            height: next,
            tx_id: proof.body_hash,
            gas: 0,
            success: true,
            root: self.root(),
            output: vec![],
            events: vec![],
            deployed: None,
        })
    }
    pub fn instant_escrow(&self) -> Option<[u8;20]> {
        let address = self.instant.as_ref().map(|r| r.asset.escrow()).unwrap_or(INSTANT_ROUTE?.0);
        instant_allowed(self.chain, self.height(), address).then_some(address)
    }

    pub fn instant_balance(&self, address: &Id) -> u128 {
        self.instant.as_ref().map_or(0, |route| route.asset.balance(address))
    }
    pub fn wrapped_escrow(&self) -> Option<[u8; 20]> {
        self.fast.as_ref().map(|f|f.asset.escrow()).or_else(||self.wrapped.as_ref().map(|w|w.escrow()))
    }
    pub fn wrapped_balance(&self, address: &Id) -> u128 {
        self.fast.as_ref().map_or_else(||self.wrapped.as_ref().map_or(0,|w|w.balance(address)),|f|f.asset.balance(address))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn four_replicas_keep_one_credit_after_restart() -> Result<()> {
        let receiver: Id = fixed(RECEIVER)?;
        let mut genesis = Ledger::genesis([0; 32], &[(receiver, 42)])?;
        genesis.chain = fixed(MAINNET)?;
        let base = std::env::temp_dir().join(format!("arq-import-restart-{}", std::process::id()));
        fs::create_dir(&base)?;
        // Only the state transition is under test. A finalized live deposit
        // does not exist yet; the Ethereum and receipt verifier tests run separately.
        let credit = VerifiedDeposit {
            fast:None,
            id: [1; 32],
            body_hash: [2; 32],
            escrow: [3; 20],
        };
        let mut roots = vec![];
        for seat in 0..4 {
            let dir = base.join(seat.to_string());
            let store = disk::Store::open(&dir)?;
            store.init(&genesis)?;
            assert!(store.commit_deposit(&credit).is_err());
            for _ in 0..4 {
                let body = store.load()?.empty_body()?;
                store.commit_empty(&body)?;
            }
            let receipt = store.commit_deposit(&credit)?;
            drop(store);
            let store = disk::Store::open(&dir)?;
            let restarted = store.load()?;
            assert_eq!(restarted.height(), 5);
            assert_eq!(restarted.root(), receipt.root);
            assert_eq!(restarted.wrapped_balance(&receiver), 1_000_000_000_000_000);
            assert_eq!(restarted.account(&receiver).unwrap().balance, 42);
            assert!(store.commit_deposit(&credit).is_err());
            assert_eq!(store.load()?.root(), restarted.root());
            let fast=VerifiedDeposit{fast:Some((receiver,1_000_005_981)),id:[3;32],body_hash:[4;32],escrow:FAST_ESCROW};
            let receipt=store.commit_deposit(&fast)?;
            let restored=store.load()?;
            assert_eq!(restored.root(),receipt.root);
            assert_eq!(restored.wrapped_escrow(),Some(FAST_ESCROW));
            assert_eq!(restored.wrapped_balance(&receiver),1_000_005_981);
            assert_eq!(restored.wrapped.as_ref().unwrap().balance(&receiver),1_000_000_000_000_000);
            assert!(store.commit_deposit(&fast).is_err());
            let second=VerifiedDeposit{id:[5;32],body_hash:[6;32],..fast};
            store.commit_deposit(&second)?;
            let restored=store.load()?;
            assert_eq!(restored.wrapped_balance(&receiver),2_000_011_962);
            roots.push(store.commit_empty(&restored.empty_body()?)?.root);
        }
        assert!(roots.windows(2).all(|r| r[0] == r[1]));
        fs::remove_dir_all(&base)?;
        Ok(())
    }

    #[test]
    fn instant_route_preserves_legacy_backing_on_restart() -> Result<()> {
        use arq_crypto::Keys;
        use arq_types::Transaction;
        let key = Keys::generate(Scheme::Ml)?;
        let sender = key.policy().address();
        let (escrow, start) = INSTANT_ROUTE.unwrap();
        let mut genesis = Ledger::genesis([9;32], &[(sender, 100_000), (fixed(RECEIVER)?,42)])?;
        genesis.chain = fixed(MAINNET)?;
        let base = std::env::temp_dir().join(format!("arq-instant-restart-{}",std::process::id()));
        fs::create_dir(&base)?;
        let db = disk::Store::open(&base)?;
        db.init(&genesis)?;
        for _ in 0..4 { db.commit_empty(&db.load()?.empty_body()?)?; }
        let credit = |escrow, id, fast| VerifiedDeposit{fast,id:[id;32],body_hash:[id;32],escrow};
        db.commit_deposit(&credit([3;20],1,None))?;
        db.commit_deposit(&credit(FAST_ESCROW,2,Some((sender,11_000_000_000))))?;
        let next = credit(escrow,3,Some((sender,SINGLE+5_981)));
        assert!(db.commit_deposit(&next).is_err());
        db.commit_empty(&db.load()?.empty_body()?)?;
        let before = db.load()?.root();
        for invalid in [
            credit([0x78;20],4,next.fast),
            credit(escrow,5,Some((sender,CAPACITY+1))),
            credit(escrow,6,Some(([0;32],1))),
        ] {
            assert!(db.commit_deposit(&invalid).is_err());
            assert_eq!(db.load()?.root(),before);
        }
        #[cfg(feature="evm-mainnet")]
        {
            let mut owner=[0x55;32];
            owner[..12].copy_from_slice(arq_evm::live::PREFIX);
            let alias=credit(escrow,7,Some((owner,SINGLE)));
            let mut trial=db.load()?;
            let legacy=trial.fast.as_ref().unwrap().encode();
            for bad in [[0;20],escrow,hex::decode("41525101000000000000000000000000000000fc")?.try_into().unwrap()] {
                let mut id=owner;
                id[12..].copy_from_slice(&bad);
                assert!(trial.admit_deposit(&credit(escrow,8,Some((id,SINGLE)))).is_err());
                assert_eq!(trial.root(),before);
            }
            trial.admit_deposit(&alias)?;
            assert_eq!(trial.instant_balance(&owner),SINGLE);
            assert_eq!(trial.fast.as_ref().unwrap().encode(),legacy);
            assert!(trial.admit_deposit(&alias).is_err());
            assert!(trial.admit_deposit(&credit(FAST_ESCROW,9,Some((owner,SINGLE)))).is_err());
            let mut unresolved=db.load()?;
            unresolved.fast.as_mut().unwrap().credit([22;32],owner,1)?;
            let root=unresolved.root();
            assert!(unresolved.admit_deposit(&alias).is_err());
            assert_eq!(unresolved.root(),root);
        }
        let receipt=db.commit_deposit(&next)?;
        assert_eq!(receipt.height,start);
        drop(db);
        let db=disk::Store::open(&base)?;
        assert_eq!(db.load()?.root(),receipt.root);
        assert_eq!(db.load()?.instant_balance(&sender),SINGLE+5981);
        assert!(db.commit_deposit(&next).is_err());
        let sign=|nonce,action|->Result<Envelope>{
            let tx=Transaction{chain:genesis.chain,sender,nonce,policy_version:0,expiry:100,
                gas_limit:70_000,max_fee_per_gas:1,action};
            let auth=key.sign(&tx.signing_input()?,TX_DOMAIN)?;
            Ok(Envelope{tx,auth})
        };
        db.submit(&sign(0,Action::Register(key.policy()))?)?;
        let burn=|recipient,units|sign(1,Action::WrappedBurn{escrow,recipient,units});
        let before=db.load()?.root();
        assert!(db.submit(&burn(escrow,1)?).is_err());
        assert!(db.submit(&burn([8;20],SINGLE+1)?).is_err());
        assert_eq!(db.load()?.root(),before);
        let tx=burn([8;20],SINGLE)?;
        let paid=db.submit(&tx)?;
        assert_eq!(paid.gas,5981);
        drop(db);
        let db=disk::Store::open(&base)?;
        assert!(db.submit(&tx).is_err());
        assert!(db.commit_deposit(&next).is_err());
        let end=db.load()?;
        assert_eq!(paid.root,end.root());
        assert_eq!(end.wrapped_balance(&sender),11_000_000_000);
        assert_eq!(end.instant_balance(&sender),0);
        assert_eq!(end.instant.as_ref().unwrap().asset.supply,5981);
        let mut owner=[0x66;32];
        owner[..12].copy_from_slice(b"ARQ-EVM-0001");
        let replacement=credit(ROLLING,71,Some((owner,DEPOSIT_MAX)));
        let mut blocked=end.clone();
        blocked.instant.as_mut().unwrap().credit([77;32],sender,1)?;
        let frozen=blocked.root();
        assert!(blocked.admit_deposit(&replacement).is_err());
        assert_eq!(blocked.root(),frozen);
        assert!(db.commit_deposit(&credit(ROLLING,72,Some((owner,DEPOSIT_MAX+1)))).is_err());
        assert_eq!(db.load()?.root(),paid.root);
        let switched=db.commit_deposit(&replacement)?;
        drop(db);
        let db=disk::Store::open(&base)?;
        let new=db.load()?;
        assert_eq!(new.root(),switched.root);
        assert_eq!(new.instant_escrow(),Some(ROLLING));
        assert_eq!(new.instant_balance(&owner),DEPOSIT_MAX);
        assert_eq!(new.retired_instant.as_ref().unwrap().asset.fees,5981);
        assert!(db.commit_deposit(&replacement).is_err());
        assert!(db.commit_deposit(&credit(escrow,73,Some((sender,1)))).is_err());
        assert_eq!(db.load()?.root(),switched.root);
        let mut full=new.clone();
        for id in 80..159 { full.admit_deposit(&credit(ROLLING,id,Some((owner,DEPOSIT_MAX))))?; }
        let full_root=full.root();
        assert_eq!(full.instant_balance(&owner),ROLLING_CAP);
        assert!(full.admit_deposit(&credit(ROLLING,159,Some((owner,1)))).is_err());
        assert_eq!(full.root(),full_root);
        drop(db);
        fs::remove_dir_all(base)?;
        Ok(())
    }
}

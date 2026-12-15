use super::*;
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};

const MAGIC: &[u8] = b"ARQ_LOCAL_DB_V1";
pub struct Store {
    dir: PathBuf,
    _lock: File,
}
impl Store {
    pub fn open(dir: &Path) -> Result<Self> {
        fs::create_dir_all(dir)?;
        let lock = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(dir.join("lock"))?;
        lock.try_lock().context("ledger is busy")?;
        Ok(Self {
            dir: dir.to_owned(),
            _lock: lock,
        })
    }
    fn write(&self, l: &Ledger) -> Result<()> {
        let mut b = MAGIC.to_vec();
        b.extend(l.chain);
        b.extend(l.height.to_le_bytes());
        b.extend(l.supply.to_le_bytes());
        b.extend(l.fees.to_le_bytes());
        b.extend((l.accounts.len() as u32).to_le_bytes());
        for (id, a) in &l.accounts {
            b.extend(id);
            a.encode(&mut b)
        }
        if let Some(wrapped) = &l.wrapped {
            b.extend(wrapped.encode());
        }
        if let Some(fast) = &l.fast { b.extend(fast.encode()); }
        if let Some(old) = &l.retired_instant {
            b.extend(deposit::INSTANT_TAG);
            b.extend(old.encode());
        }
        if let Some(instant) = &l.instant {
            b.extend(deposit::route_tag(instant.asset.escrow()));
            b.extend(instant.encode());
        }
        #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
        if !l.evm.is_empty() {
            b.extend(arq_evm::TAG);
            b.extend((l.evm.len() as u32).to_le_bytes());
            b.extend(&l.evm);
        }
        #[cfg(feature = "ai-trial")]
        if let Some(job) = &l.ai { job.write(&mut b); }
        #[cfg(feature = "model-execution")]
        if let Some(models) = &l.models { models.write(&mut b); }
        b.extend(l.root());
        let tmp = self.dir.join("snapshot.next");
        let mut f = File::create(&tmp)?;
        f.write_all(&b)?;
        f.sync_all()?;
        fs::rename(tmp, self.dir.join("snapshot"))?;
        File::open(&self.dir)?.sync_all()?;
        Ok(())
    }
    pub fn init(&self, l: &Ledger) -> Result<()> {
        ensure!(
            l.height == 0 && !self.dir.join("snapshot").try_exists()?,
            "database already initialized or non-genesis state"
        );
        self.write(l)
    }
    pub fn commit_deposit(&self, proof: &deposit::VerifiedDeposit) -> Result<Receipt> {
        let mut ledger = self.load()?;
        let receipt = ledger.admit_deposit(proof)?;
        self.write(&ledger)?;
        Ok(receipt)
    }
    pub fn commit_batch(&self, body: &[u8]) -> Result<Receipt> {
        let mut ledger = self.load()?;
        let receipt = ledger.apply_transfer_batch(body)?;
        self.write(&ledger)?;
        Ok(receipt)
    }
    pub fn commit_empty(&self, body: &[u8]) -> Result<Receipt> {
        let mut ledger = self.load()?;
        let receipt = ledger.advance_empty(body)?;
        self.write(&ledger)?;
        Ok(receipt)
    }
    pub fn submit(&self, e: &Envelope) -> Result<Receipt> {
        let mut l = self.load()?;
        let receipt = l.apply(e)?;
        self.write(&l)?;
        Ok(receipt)
    }
    pub fn load(&self) -> Result<Ledger> {
        Self::read_snapshot(&self.dir)
    }
    /// Read one atomically published snapshot without taking the writer lock.
    pub fn read_snapshot(dir: &Path) -> Result<Ledger> {
        const MAX_DB: u64 = 40 * 1024 * 1024;
        let mut b = Vec::new();
        File::open(dir.join("snapshot"))?
            .take(MAX_DB + 1)
            .read_to_end(&mut b)?;
        ensure!(b.len() as u64 <= MAX_DB, "oversize snapshot");
        let mut r = Reader(&b);
        ensure!(r.take(MAGIC.len())? == MAGIC, "invalid database version");
        let chain = r.array()?;
        let height = r.u64()?;
        let supply = r.u128()?;
        let fees = r.u128()?;
        let n = u32::from_le_bytes(r.array()?) as usize;
        ensure!(n > 0 && n <= MAX_ACCOUNTS, "bad account count");
        let mut accounts = BTreeMap::new();
        let mut total = fees;
        for _ in 0..n {
            let id = r.array()?;
            ensure!(
                accounts.last_key_value().is_none_or(|(last, _)| last < &id),
                "unordered accounts"
            );
            let a = Account::read(&mut r)?;
            total = total.checked_add(a.balance).context("supply overflow")?;
            accounts.insert(id, a);
        }
        ensure!(
            accounts.values().filter(|a| a.contract.is_some()).count() <= arq_vm::MAX_CONTRACTS,
            "contract count limit"
        );
        // Original snapshots end with just the native root. The tagged extension
        // is included in the new state commitment whenever the pilot is active.
        let remaining_extensions = |bytes: &[u8]| {
            #[cfg(feature = "ai-trial")]
            if bytes.starts_with(ai::STATE) { return false; }
            #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
            if bytes.starts_with(arq_evm::TAG) { return false; }
            bytes.len() != 32
        };
        let wrapped = if remaining_extensions(r.0) { Some(wrapped::Wrapped::read(&mut r, false)?) } else { None };
        let fast = if remaining_extensions(r.0) { Some(wrapped::FastReserve::read(&mut r)?) } else { None };
        let mut instant = if r.0.len() > 32 && r.0.starts_with(deposit::INSTANT_TAG) {
            r.take(deposit::INSTANT_TAG.len())?;
            let (escrow, _) = deposit::INSTANT_ROUTE.context("instant route disabled")?;
            ensure!(fast.is_some() && deposit::instant_allowed(chain, height, escrow), "inactive route");
            let route = wrapped::FastReserve::read_route(&mut r, escrow)?;
            ensure!(route.asset.supply <= deposit::CAPACITY, "escrow balance exceeds capacity");
            Some(route)
        } else { None };
        let retired_instant = if r.0.len() > 32 && r.0.starts_with(deposit::ROLLING_TAG) {
            let prior = instant.take().context("missing predecessor")?;
            deposit::require_drained(&prior)?;
            r.take(deposit::ROLLING_TAG.len())?;
            ensure!(deposit::instant_allowed(chain, height, deposit::ROLLING), "inactive replacement");
            let next = wrapped::FastReserve::read_route(&mut r, deposit::ROLLING)?;
            ensure!(next.asset.supply <= deposit::ROLLING_CAP, "replacement capacity");
            instant = Some(next);
            Some(prior)
        } else { None };
        #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
        let evm = if r.0.len() == 32 || !r.0.starts_with(arq_evm::TAG) { vec![] } else {
            ensure!(r.take(arq_evm::TAG.len())? == arq_evm::TAG, "wrong EVM extension");
            let data = r.blob(8_000_000)?;
            ensure!(!data.is_empty(), "empty EVM extension");
            data
        };
        #[cfg(feature = "ai-trial")]
        let ai = if r.0.len() == 32 { None } else {
            #[cfg(feature="qwen-execution-v2")]
            ensure!(ai::enabled(chain,height), "execution disabled");
            #[cfg(not(feature="qwen-execution-v2"))]
            ensure!(hex::encode(chain) != deposit::MAINNET, "trial only");
            #[cfg(all(any(feature="evm-trial",feature="evm-mainnet"),not(feature="qwen-execution-trial")))]
            ensure!(evm.is_empty(),"AI trial cannot coexist with EVM state");
            Some(ai::Job::read(&mut r)?)
        };
        #[cfg(feature = "model-execution")]
        let models = if r.0.len() == 32 { None } else {
            ensure!(models::enabled(chain,height) && ai.as_ref().is_some_and(ai::Job::tuned), "invalid model snapshot");
            Some(models::State::read(&mut r)?)
        };
        let expected: Id = r.array()?;
        r.finish()?;
        let l = Ledger {
            #[cfg(feature = "ai-trial")]
            ai,
            #[cfg(feature = "model-execution")]
            models,
            chain,
            height,
            supply,
            fees,
            accounts,
            wrapped,
            fast,
            retired_instant,
            instant,
            #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
            evm,
        };
        ensure!(
            total == supply && expected == l.root(),
            "snapshot integrity failure"
        );
        Ok(l)
    }
}


// No caller-supplied snapshot can be persisted. Only the exact state verified
// under this store's lock can be consumed, once, after certification.
pub struct PreparedBatch<'a> {
    store: &'a Store,
    parent: Id,
    next: Ledger,
    receipt: Receipt,
}
impl Store {
    pub fn prepare_batch(&self, body:&[u8], parent:Id) -> Result<PreparedBatch<'_>> {
        let mut next=self.load()?;
        ensure!(next.root()==parent, "batch parent changed");
        let receipt=next.apply_transfer_batch(body)?;
        Ok(PreparedBatch{store:self,parent,next,receipt})
    }
}
impl PreparedBatch<'_> {
    pub fn receipt(&self)->&Receipt { &self.receipt }
    pub fn commit(self, tx:Id, root:Id)->Result<Receipt>{
        ensure!(self.receipt.tx_id==tx && self.next.root()==root && self.receipt.root==root, "wrong certified batch");
        ensure!(self.store.load()?.root()==self.parent, "stale batch parent");
        self.store.write(&self.next)?;
        Ok(self.receipt)
    }
}

#[cfg(all(test,feature="evm-mainnet"))]
#[test]
#[ignore="requires a public snapshot and disposable evm/live-fixtures.mjs vectors"]
fn live_roundtrip() -> Result<()> {
    let fixture=PathBuf::from(std::env::var("ARQ_TEST_VECTORS")?);
    let db=fixture.join(format!("scratch-{}",std::process::id()));
    fs::create_dir(&db)?;
    let store=Store::open(&db)?;
    let mut state=Store::read_snapshot(Path::new(&std::env::var("ARQ_TEST_SNAPSHOT")?))?;
    let get=|name:&str|fs::read(fixture.join(name));
    let mut payer=[0;32];
    payer[..12].copy_from_slice(arq_evm::live::PREFIX);
    payer[12..].copy_from_slice(&get("payer")?);
    assert!(state.apply_transfer_batch(&get("self")?).is_err());
    state.fast.as_mut().unwrap().credit([0x78;32],payer,1_000_000_000)?;
    let initial=state.root();
    store.write(&state)?;
    for name in ["wrong","expensive","dust","overspend"] {
        assert!(store.commit_batch(&get(name)?).is_err());
        assert_eq!(store.load()?.root(),initial);
    }
    let mut paid=0;
    for name in ["self","deploy","revert","enroll","dual"] {
        let raw=get(name)?;
        if name=="dual" {assert!(store.commit_batch(&get("unsigned")?).is_err())}
        if name=="enroll" || name=="dual" {
            for pos in [1,30000] {
                let mut bad=raw.clone();
                let n=bad.len();
                bad[n-pos]^=1;
                assert!(store.commit_batch(&bad).is_err());
            }
        }
        let receipt=store.commit_batch(&raw)?;
        if name=="self" {assert_eq!(receipt.gas,21000);}
        let out=String::from_utf8(receipt.output)?;
        assert_eq!(out.contains("\"status\":\"0x0\""),name=="revert");
        assert!(store.commit_batch(&raw).is_err());
        paid+=receipt.gas as u128;
        let current=store.load()?;
        assert_eq!(current.root(),receipt.root);
        assert_eq!(current.wrapped_balance(&payer)+paid,1_000_000_000);
        assert_eq!(current.fees(),state.fees());
    }
    Ok(())
}

#[cfg(all(test,feature="evm-mainnet"))]
#[path="return_test.rs"]
mod return_test;

#[cfg(all(test, feature = "qwen-execution-trial", any(feature = "evm-mainnet", feature = "evm-trial")))]
#[test]
fn qwen_snapshot_binds_evm_and_progress() -> Result<()> {
    let mut l = Ledger::genesis([41; 32], &[([2; 32], 1000)])?;
    l.height = 39;
    let native = l.root();
    l.evm = vec![1, 2, 3];
    let previous = hash(&[b"ARQ_EVM_STATE_V1", &native, &l.evm]);
    assert_eq!(l.root(), previous);
    l.ai = Some(ai::Job::Run {
        tuned: false, request: [33; 32], limit: 20, prompt: vec![42], generated: vec![10],
    });
    let root = l.root();
    assert_ne!(root, previous);
    let dir = std::env::temp_dir().join(format!("arq-qwen-mixed-{}", std::process::id()));
    fs::create_dir(&dir)?;
    let store = Store::open(&dir)?;
    store.write(&l)?;
    let mut r = store.load()?;
    assert_eq!(r.root(), root);
    if let Some(ai::Job::Run { generated, .. }) = &mut r.ai {
        generated.push(99);
    }
    assert_ne!(r.root(), root);
    r = store.load()?;
    r.evm[0] ^= 1;
    assert_ne!(r.root(), root);
    let mut b = fs::read(dir.join("snapshot"))?;
    let pos = b.len()-36;
    b[pos] ^= 1;
    fs::write(dir.join("snapshot"), &b)?;
    assert!(store.load().is_err());
    drop(store);
    fs::remove_dir_all(dir)?;
    Ok(())
}

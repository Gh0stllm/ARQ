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
        #[cfg(feature = "evm-trial")]
        if !l.evm.is_empty() {
            b.extend(arq_evm::TAG);
            b.extend((l.evm.len() as u32).to_le_bytes());
            b.extend(&l.evm);
        }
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
            #[cfg(feature = "evm-trial")]
            if bytes.starts_with(arq_evm::TAG) { return false; }
            bytes.len() != 32
        };
        let wrapped = if remaining_extensions(r.0) { Some(wrapped::Wrapped::read(&mut r, false)?) } else { None };
        let fast = if remaining_extensions(r.0) { Some(wrapped::FastReserve::read(&mut r)?) } else { None };
        #[cfg(feature = "evm-trial")]
        let evm = if r.0.len() == 32 { vec![] } else {
            ensure!(r.take(arq_evm::TAG.len())? == arq_evm::TAG, "wrong staging extension");
            let data = r.blob(8_000_000)?;
            ensure!(!data.is_empty(), "empty staging extension");
            data
        };
        let expected: Id = r.array()?;
        r.finish()?;
        let l = Ledger {
            chain,
            height,
            supply,
            fees,
            accounts,
            wrapped,
            fast,
            #[cfg(feature = "evm-trial")]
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

use super::*;
use arq_types::Reader;
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};

/// One directory per local key and chain. External rollback of the directory
/// requires operator recovery from a trusted checkpoint before signing resumes.
pub struct Journal {
    dir: PathBuf,
    chain: Id,
    key: Id,
    _lock: File,
}
const MAGIC: &[u8] = b"ARQ_SIGNER_V1";
impl Journal {
    pub fn create(dir: &Path, chain: Id, key: &Policy) -> Result<Self> {
        ensure!(key.scheme() == Scheme::Ml, "validator requires ML-DSA");
        fs::create_dir(dir)?;
        let lock = File::create_new(dir.join("lock"))?;
        lock.try_lock()?;
        let j = Self {
            dir: dir.to_owned(),
            key: key.address(),
            chain,
            _lock: lock,
        };
        j.save(&[])?;
        File::open(
            dir.parent()
                .filter(|p| !p.as_os_str().is_empty())
                .unwrap_or(Path::new(".")),
        )?
        .sync_all()?;
        Ok(j)
    }
    pub fn open(dir: &Path, chain: Id, key: &Policy) -> Result<Self> {
        let j = Self::locked(dir, chain, key)?;
        j.prior()?;
        Ok(j)
    }
    fn locked(dir: &Path, chain: Id, key: &Policy) -> Result<Self> {
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .open(dir.join("lock"))?;
        lock.try_lock()?;
        let j = Self {
            dir: dir.to_owned(),
            key: key.address(),
            chain,
            _lock: lock,
        };
        Ok(j)
    }
    fn header(&self) -> Vec<u8> {
        [MAGIC, &self.chain, &self.key].concat()
    }
    fn save(&self, data: &[u8]) -> Result<()> {
        let mut b = self.header();
        b.extend(data);
        b.extend(hash(&[&b]));
        let tmp = self.dir.join("decision.next");
        let mut f = File::create(&tmp)?;
        f.write_all(&b)?;
        f.sync_all()?;
        fs::rename(tmp, self.dir.join("decision"))?;
        File::open(&self.dir)?.sync_all()?;
        Ok(())
    }
    fn raw(&self) -> Result<Vec<u8>> {
        let mut b = Vec::new();
        File::open(self.dir.join("decision"))?
            .take(513)
            .read_to_end(&mut b)?;
        let header = self.header();
        ensure!(
            b.len() >= header.len() + 32 && b.len() <= 512 && b.starts_with(&header),
            "invalid signing journal"
        );
        let (data, sum) = b.split_at(b.len() - 32);
        ensure!(hash(&[data]) == sum, "corrupt signing journal");
        Ok(data[header.len()..].to_vec())
    }
    fn prior(&self) -> Result<Vec<u8>> {
        let record = self.raw()?;
        if !record.is_empty() {
            ensure!(
                record.len() == 8 + 8 + 1 + 32 && matches!(record[16], 1 | 2),
                "invalid signing record"
            );
        }
        Ok(record)
    }

    /// Retire a journal before releasing a roster change signature. Persist the
    /// previous decision as well. An older binary rejects this record's length.
    /// Only a retry of the exact same checkpoint and handoff is admissible.
    pub fn seal_handoff(
        dir: &Path,
        chain: Id,
        key: &Policy,
        first: u64,
        commitment: Id,
        retained: bool,
    ) -> Result<()> {
        ensure!(first > 1 && commitment != [0; 32], "invalid transition");
        let journal = Self::locked(dir, chain, key)?;
        let data = journal.raw()?;
        let mut seal = b"ARQ_RETIRED_V1".to_vec();
        seal.extend(first.to_le_bytes());
        seal.extend(commitment);
        seal.push(u8::from(retained));
        if data.starts_with(b"ARQ_RETIRED_V1") {
            ensure!(data.starts_with(&seal), "conflicting handoff");
            ensure!(
                data.len() == seal.len() + if retained { 49 } else { 0 },
                "invalid sealed decision"
            );
            return journal.save(&data);
        }
        let prior = journal.prior()?;
        ensure!(retained == !prior.is_empty(), "unexpected signing history");
        if retained {
            ensure!(
                Reader(&prior).u64()? < first,
                "already voted across boundary"
            );
        }
        seal.extend(prior);
        journal.save(&seal)
    }
    /// A fresh driver has no recovered lock for an interrupted height. It may
    /// rejoin after replaying that height from a verified commit certificate.
    pub fn require_fresh_height(&self, height: u64) -> Result<()> {
        let previous = self.prior()?;
        ensure!(
            previous.is_empty() || Reader(&previous).u64()? < height,
            "unfinished voting height requires certified catch-up"
        );
        Ok(())
    }
    /// Match the durable decision before reconstructing the one interrupted round.
    /// In particular, a higher round is never a substitute for a lost lock.
    pub fn recovery_phase(&self, ballot: &Ballot, seat: u16) -> Result<Option<Phase>> {
        let previous = self.prior()?;
        if previous.is_empty() {
            return Ok(None);
        }
        let mut record = Reader(&previous);
        let height = record.u64()?;
        if height < ballot.height {
            return Ok(None);
        }
        ensure!(
            height == ballot.height && record.u64()? == ballot.round,
            "recovery slot mismatch"
        );
        let mut expected = ballot.clone();
        expected.phase = match record.byte()? {
            1 => Phase::Prevote,
            2 => Phase::Precommit,
            _ => anyhow::bail!("invalid recorded phase"),
        };
        ensure!(
            hash(&[&expected.bytes(seat)]) == record.array::<32>()?,
            "recovery conflicts with recorded vote"
        );
        Ok(Some(expected.phase))
    }

    /// Additional height-wide lock for the successor committee. The caller
    /// holds this journal's exclusive lock until after signing and publication.
    fn execution(&self) -> Result<Option<(u64, Id, Id)>> {
        let path = self.dir.join("execution");
        let f = match File::open(path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        let mut raw = Vec::new();
        f.take(105).read_to_end(&mut raw)?;
        ensure!(
            raw.len() == 104 && hash(&[b"ARQ_LOCK_V1", &self.header(), &raw[..72]]) == raw[72..],
            "corrupt execution lock"
        );
        let mut r = Reader(&raw);
        Ok(Some((r.u64()?, r.array()?, r.array()?)))
    }
    pub fn bind_execution(
        &mut self,
        chain: Id,
        key: &Policy,
        height: u64,
        block: Id,
        digest: Id,
    ) -> Result<()> {
        ensure!(
            chain == self.chain && key.address() == self.key && height > 0,
            "wrong execution scope"
        );
        let prev = self.prior()?;
        ensure!(
            prev.is_empty() || Reader(&prev).u64()? <= height,
            "stale execution"
        );
        if let Some((h, b, d)) = self.execution()? {
            ensure!(
                h < height || (h == height && b == block && d == digest),
                "conflicting execution"
            );
        }
        let mut raw = height.to_le_bytes().to_vec();
        raw.extend(block);
        raw.extend(digest);
        raw.extend(hash(&[b"ARQ_LOCK_V1", &self.header(), &raw]));
        let tmp = self.dir.join("execution.next");
        let mut file = File::create(&tmp)?;
        file.write_all(&raw)?;
        file.sync_all()?;
        fs::rename(tmp, self.dir.join("execution"))?;
        File::open(&self.dir)?.sync_all()?;
        Ok(())
    }

    pub fn sign(
        &mut self,
        committee: &Committee,
        id: u16,
        k: &Keys,
        ballot: &Ballot,
    ) -> Result<Attestation> {
        committee.require_signer(id, k)?;
        ensure!(
            ballot.chain == self.chain
                && ballot.set == committee.id
                && k.policy().address() == self.key,
            "wrong signer scope"
        );
        if let Some((h, block, _)) = self.execution()? {
            ensure!(
                ballot.height == h && ballot.round == 0 && ballot.block == Some(block),
                "vote outside execution lock"
            );
        }
        let message = ballot.bytes(id);
        let digest = hash(&[&message]);
        let slot = (ballot.height, ballot.round, ballot.phase as u8);
        let mut record = Vec::new();
        record.extend(slot.0.to_le_bytes());
        record.extend(slot.1.to_le_bytes());
        record.push(slot.2);
        record.extend(digest);
        let previous = self.prior()?;
        if !previous.is_empty() {
            let mut r = Reader(&previous);
            let prev = (r.u64()?, r.u64()?, r.byte()?);
            ensure!(
                slot > prev || (slot == prev && r.array::<32>()? == digest),
                "stale or conflicting signing decision"
            );
        }
        // Rewrite even on retry to repeat all durability barriers after an I/O error.
        self.save(&record)?;
        Ok(Attestation {
            voter: id,
            signature: k.sign(&message, DOMAIN)?,
        })
    }
}

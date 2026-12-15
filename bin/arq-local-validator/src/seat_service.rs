//! Resident successor seat. No network listener, no key import from peer files.
//! Verify the handover, an optional fixed certified checkpoint, and the entire suffix.
use super::*;
use arq_local_validator::handoff::{Successor, verified_successor};
use arq_state::Ledger;
use std::io::BufRead;

const MAX: u64 = 36_000_041 + 12 * (3312 + arq_cat5::VOTE_SIZE) as u64;

pub(super) fn read_cert(path: &Path) -> Result<Vec<u8>> {
    if !path.try_exists()? {
        use std::process::{Command, Stdio};
        let compressed = path.with_extension("zst");
        let meta = fs::symlink_metadata(&compressed)?;
        ensure!(
            meta.is_file() && meta.len() <= MAX + 200_000,
            "bad compressed archive"
        );
        let mut child = Command::new("/usr/bin/zstd")
            .args(["-q", "-d", "-M64MB", "-c"])
            .arg(compressed)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .spawn()?;
        let mut data = Vec::new();
        let result = child
            .stdout
            .take()
            .context("missing decoder")?
            .take(MAX + 1)
            .read_to_end(&mut data);
        if result.is_err() || data.len() > MAX as usize {
            let _ = child.kill();
        }
        let status = child.wait()?;
        result?;
        ensure!(
            status.success() && (41..=MAX as usize).contains(&data.len()),
            "invalid compressed archive"
        );
        return Ok(data);
    }
    let f = File::open(path)?;
    ensure!(
        f.metadata()?.is_file() && f.metadata()?.len() <= MAX,
        "bad archive size"
    );
    let mut data = Vec::new();
    f.take(MAX + 1).read_to_end(&mut data)?;
    ensure!(data.len() <= MAX as usize, "oversized archive");
    Ok(data)
}

fn receipt(root: &Path, state: &mut Ledger, body: &[u8]) -> Result<arq_state::Receipt> {
    let witness = check_deposit(root, body)?;
    apply_body(state, body, witness.as_ref())
}

// A peer never supplies these fields. Publish only after local persistence or
// authenticated replay. If the process dies after writing the snapshot the
// next startup reconstructs the exact receipt, including VM output.
fn publish_receipt(dir: &Path, chain: Id, r: &arq_state::Receipt) -> Result<()> {
    let folder = dir.join("receipts");
    if !folder.try_exists()? {
        fs::create_dir(&folder)?;
        File::open(dir)?.sync_all()?;
    }
    let data = format!(
        "chain={} height={} tx={} root={} gas={} success={} output={} events={} deployed={}\n",
        hex::encode(chain),
        r.height,
        hex::encode(r.tx_id),
        hex::encode(r.root),
        r.gas,
        r.success,
        hex::encode(&r.output),
        r.events.len(),
        r.deployed.map(hex::encode).unwrap_or_default()
    );
    let path = folder.join(r.height.to_string());
    if path.try_exists()? {
        ensure!(
            fs::symlink_metadata(&path)?.is_file()
                && fs::metadata(&path)?.len() == data.len() as u64
                && fs::read(&path)? == data.as_bytes(),
            "conflicting local receipt"
        );
        return Ok(());
    }
    let tmp = folder.join("receipt.next");
    if tmp.try_exists()? {
        fs::remove_file(&tmp)?;
    }
    let mut f = File::create_new(&tmp)?;
    f.write_all(data.as_bytes())?;
    f.sync_all()?;
    fs::hard_link(&tmp, &path)?;
    fs::remove_file(tmp)?;
    File::open(folder)?.sync_all()?;
    Ok(())
}

struct Worker<'a> {
    root: &'a Path,
    dir: std::path::PathBuf,
    me: usize,
    epoch: Successor,
    state: Ledger,
    journal: Journal,
    vote: Keys,
    strong: Zeroizing<Vec<u8>>,
}

impl Worker<'_> {
    // The ledger and the worker must stay together. A failed write terminates
    // the process. On restart a valid pending archive wins over a new proposal.
    fn commit(&mut self, data: &[u8], store: &Store, h: u64) -> Result<bool> {
        let root = self.root;
        let mut tx = None;
        let mut next = self.state.clone();
        if self
            .epoch
            .replay(&mut next, data, |state, body| {
                let r = receipt(root, state, body)?;
                tx = Some(body.to_vec());
                Ok(r)
            })
            .is_err()
        {
            return Ok(false);
        }
        self.state = next;
        let body = tx.context("missing execution")?;
        let blocks = self.dir.join("blocks");
        let path = blocks.join(h.to_string());
        if !path.try_exists()? {
            let tmp = blocks.join("incoming.next");
            let mut file = File::create(&tmp)?;
            file.write_all(data)?;
            file.sync_all()?;
            fs::rename(tmp, path)?;
            File::open(blocks)?.sync_all()?;
        }
        let witness = check_deposit(self.root, &body)?;
        let r = commit_body(store, &body, witness.as_ref())?;
        ensure!(
            r.height == h && r.root == self.state.root() && r.tx_id == hash(&[&body]) && r.success,
            "ledger diverged"
        );
        publish_receipt(&self.dir, self.state.chain(), &r)?;
        Ok(true)
    }

    fn step(&mut self, h: u64, replaying: bool, release: u64) -> Result<&'static str> {
        ensure!(self.state.height().checked_add(1) == Some(h), "stale round");
        let store = Store::open(&self.dir.join("db"))?;
        let mut copy = store.load()?;
        let parent = self.state.root();
        ensure!(
            copy.chain() == self.state.chain() && copy.height() + 1 == h && copy.root() == parent,
            "tip changed"
        );
        let bus = self.root.join("rounds").join(h.to_string());
        let cert = self.dir.join("blocks").join(h.to_string());
        if cert.try_exists()? || replaying {
            let pending = cert.try_exists()?;
            let data = read_cert(&if pending { cert } else { bus.join("incoming") })?;
            if !self.commit(&data, &store, h)? {
                ensure!(!pending, "invalid local archive");
                return Ok("invalid");
            }
            return Ok("done");
        }
        let body = candidate_file(&bus.join("candidate.tx"))?;
        let r = receipt(self.root, &mut copy, &body)?;
        ensure!(
            r.height == copy.height() && r.root == copy.root(),
            "preview mismatch"
        );
        let me = self.me;
        let seat = me as u8;
        let candidate = self.epoch.candidate(parent, &body, &r)?;
        let wire = candidate.lock(&mut self.journal, seat, &self.vote)?;
        if !recovery::exists(&bus, me, "selection")? {
            recovery::persist(&bus, me, "selection", &wire)?;
        }
        let load = |i, k| -> Option<Vec<u8>> {
            if recovery::exists(&bus, i, k).ok()? {
                recovery::load(&bus, i, k).ok()
            } else {
                None
            }
        };
        let entries: Vec<_> = (0..12)
            .filter_map(|i| {
                let raw = load(i, "selection")?;
                candidate.verify(i as u8, &raw).ok()?;
                Some((i as u8, raw))
            })
            .collect();
        if entries.len() < 8 {
            return Ok("need selection");
        }
        let selected = candidate.select(&entries)?;
        let mut ballot = selected.prevote(seat)?;
        let prior = self.journal.recovery_phase(&ballot, seat.into())?;
        let mut votes: Vec<Attestation> = vec![];
        for phase in [Phase::Prevote, Phase::Precommit] {
            ballot.phase = phase;
            let kind = recovery::label(&ballot);
            if !(phase == Phase::Prevote && prior == Some(Phase::Precommit)) {
                let sig = selected.vote(
                    &mut self.journal,
                    seat,
                    &self.vote,
                    if phase == Phase::Precommit {
                        Some(&votes)
                    } else {
                        None
                    },
                )?;
                if !recovery::exists(&bus, me, kind)? {
                    let mut raw = vec![];
                    sig.signature.encode(&mut raw);
                    recovery::persist(&bus, me, kind, &raw)?;
                }
            }
            votes = (0..12)
                .filter_map(|i| {
                    let signature = recovery::signature(&load(i, kind)?).ok()?;
                    let a = Attestation {
                        voter: i as u16,
                        signature,
                    };
                    selected.check_vote(seat, phase, &a).ok()?;
                    Some(a)
                })
                .collect();
            if votes.len() < 8 || !votes.iter().any(|v| v.voter == me as u16) {
                return Ok(if phase == Phase::Prevote {
                    "need prevote"
                } else {
                    "need precommit"
                });
            }
        }
        if !recovery::exists(&bus, me, "cat5")? {
            let pair = selected.category_vote(
                &mut self.journal,
                seat,
                &self.vote,
                &self.strong,
                &votes,
            )?;
            recovery::persist(&bus, me, "cat5", &pair)?;
        }
        let strong: Vec<_> = (0..12)
            .filter_map(|i| {
                let raw = load(i, "cat5")?;
                selected.check_pair(i as u8, &raw).ok()?;
                Some(raw)
            })
            .collect();
        if strong.len() < 8 {
            return Ok("need cat5");
        }
        if body.len() == 3481
            && body[114] == 10
            && strong
                .iter()
                .filter(|x| votes.iter().any(|v| v.voter == u16::from(x[202])))
                .count()
                < 8
        {
            return Ok(if votes.len() <= strong.len() {
                "need precommit"
            } else {
                "need cat5"
            });
        }
        let when = std::time::UNIX_EPOCH
            .checked_add(Duration::from_millis(release))
            .context("bad slot time")?;
        if let Ok(delay) = when.duration_since(std::time::SystemTime::now()) {
            ensure!(delay <= Duration::from_secs(6), "slot too far ahead");
            std::thread::sleep(delay);
        }
        archive::save(
            &self.dir,
            &body,
            &Certificate { ballot, votes },
            &strong,
            &[],
        )?;
        ensure!(
            self.commit(&read_cert(&cert)?, &store, h)?,
            "invalid local certificate"
        );
        Ok("done")
    }
}

#[cfg(feature = "model-archive")]
pub(super) fn check_resume(root: &Path, me: usize, pin: &Path) -> Result<()> {
    ensure!(me < 12, "invalid seat");
    arq_state::ai::set_seat(me % 4)?;
    let dir = root.join(format!("val-{me}"));
    let origin = Store::read_snapshot(&root.join("genesis/checkpoint"))?;
    let mut epoch = verified_successor(&root.join("genesis/transition.bin"),
        origin.chain(), origin.height(), origin.root())?;
    let mut state = Store::read_snapshot(pin)?;
    let local = Store::read_snapshot(&dir.join("db"))?;
    epoch.resume_archive(&state, &read_cert(&dir.join("blocks").join(state.height().to_string()))?)?;
    for h in state.height()+1..=local.height() {
        let raw = read_cert(&dir.join("blocks").join(h.to_string()))?;
        epoch.replay(&mut state, &raw, |s, body| receipt(root, s, body))?;
    }
    ensure!(state.height() == local.height() && state.chain() == local.chain()
        && state.root() == local.root(), "unverified tip");
    println!("verified={} root={}", state.height(), hex::encode(state.root()));
    Ok(())
}

pub fn serve(root: &Path, me: usize) -> Result<()> {
    ensure!(
        me < 12 && !cfg!(feature = "hybrid-trial"),
        "invalid seat or build"
    );
    #[cfg(feature = "qwen-execution-trial")]
    arq_state::ai::set_seat(me % 4)?;
    let dir = root.join(format!("val-{me}"));
    let mut state = Store::read_snapshot(&root.join("genesis/checkpoint"))?;
    let mut epoch = verified_successor(
        &root.join("genesis/transition.bin"),
        state.chain(),
        state.height(),
        state.root(),
    )?;
    let vote = key(&dir.join("vote.arqkey"))?;
    let journal = epoch.signer(&dir.join("signer"), me as u8, &vote)?;
    let local = Store::read_snapshot(&dir.join("db"))?;
    #[cfg(feature = "model-archive")]
    for (height, path) in [(92925, "/opt/arq-rolling-pin-92925/pin"),
                           (90411, "/opt/arq-rolling-pin-90411/pin"),
                           (86997, "/opt/arq-bind-86997/pin")] {
        let pin = Path::new(path);
        if local.height() >= height && pin.join("snapshot").try_exists()? {
            let checkpoint = Store::read_snapshot(pin)?;
            ensure!(checkpoint.height() == height, "wrong resume height");
            epoch.resume_archive(&checkpoint, &read_cert(&dir.join("blocks").join(height.to_string()))?)?;
            state = checkpoint;
            break;
        }
    }
    for h in state.height() + 1..=local.height() {
        let raw = read_cert(&dir.join("blocks").join(h.to_string()))?;
        let mut result = None;
        epoch.replay(&mut state, &raw, |s, body| {
            let executed = receipt(root, s, body)?;
            result = Some(executed.clone());
            Ok(executed)
        })?;
        publish_receipt(
            &dir,
            state.chain(),
            &result.context("missing authenticated receipt")?,
        )?;
    }
    ensure!(
        state.height() == local.height()
            && state.chain() == local.chain()
            && state.root() == local.root(),
        "unverified tip"
    );
    let mut strong = Zeroizing::new(Vec::new());
    let credentials =
        std::env::var_os("CREDENTIALS_DIRECTORY").context("no credential directory")?;
    File::open(Path::new(&credentials).join("arq-cat5.key"))?
        .take(5025)
        .read_to_end(&mut strong)?;
    ensure!(strong.len() == 5024, "wrong key size");
    let mut worker = Worker {
        root,
        dir,
        me,
        epoch,
        state,
        journal,
        vote,
        strong,
    };
    #[cfg(feature = "model-archive")]
    if std::env::var_os("ARQ_WAIT_REPLAY").is_some() {
        println!("ready");
        std::io::stdout().flush()?;
    }
    let input = std::io::stdin();
    let mut input = input.lock();
    loop {
        let mut line = String::new();
        if input.by_ref().take(96).read_line(&mut line)? == 0 {
            break;
        }
        ensure!(line.ends_with('\n'), "truncated command");
        let parts: Vec<_> = line.split_whitespace().collect();
        let [action, height, release] = parts.as_slice() else {
            bail!("bad instruction")
        };
        ensure!(matches!(*action, "step" | "replay"), "unknown instruction");
        println!(
            "{}",
            worker.step(height.parse()?, *action == "replay", release.parse()?)?
        );
        std::io::stdout().flush()?;
    }
    Ok(())
}

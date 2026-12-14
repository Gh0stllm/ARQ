//! Offline barrier between the four-seat proposer and the successor worker.
//! Only the explicit seal operation touches signing material.
use super::*;
use arq_local_validator::handoff::{CHAIN, Endorser, Proof};

fn exact(path: &Path, size: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let input = File::open(path)?;
    ensure!(input.metadata()?.is_file(), "expected regular public file");
    input.take(size as u64 + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() == size, "invalid roster file size");
    Ok(bytes)
}

pub(super) fn run(root: &Path, me: usize, height: u64, root_hex: &str, seal: bool) -> Result<()> {
    ensure!(
        me < 12 && !cfg!(feature = "hybrid-trial"),
        "wrong seat or build"
    );
    #[cfg(feature = "qwen-execution-trial")]
    arq_state::ai::set_seat(me % 4)?;
    let genesis = root.join("genesis");
    let dir = root.join(format!("val-{me}"));
    let db = dir.join("db");
    let state = Store::read_snapshot(&db)?;
    let checkpoint = Store::read_snapshot(&genesis.join("checkpoint"))?;
    ensure!(
        hex::encode(state.chain()) == CHAIN
            && state.height() == height
            && height > 4
            && hex::encode(state.root()) == root_hex
            && checkpoint.height() == height
            && checkpoint.chain() == state.chain()
            && checkpoint.root() == state.root(),
        "wrong checkpoint"
    );
    let legacy = exact(&genesis.join("voting.bin"), 12 * 1953)?;
    let category = exact(&genesis.join("category.bin"), 12 * arq_cat5::SEAT_PK_LEN)?;
    let manifest = Proof {
        legacy: &legacy,
        category: &category,
        release: &[],
        accept: &[],
    };
    manifest.check_roster(state.chain(), height, state.root())?;
    let keys = legacy[..4 * 1953]
        .chunks_exact(1953)
        .map(|chunk| {
            let mut r = Reader(chunk);
            let k = Policy::read(&mut r)?;
            r.finish()?;
            Ok((k, 1))
        })
        .collect::<Result<Vec<_>>>()?;
    let committee = Committee::new(keys)?;
    let mut parent = Store::read_snapshot(&genesis.join("parent"))?;
    ensure!(
        parent.chain() == state.chain() && parent.height().checked_add(1) == Some(height),
        "wrong parent"
    );
    archive::verify_record(
        root,
        &dir,
        &committee,
        &mut parent,
        &genesis.join("last.bin"),
        apply_body,
    )?;
    ensure!(
        parent.height() == height && parent.root() == state.root(),
        "old certificate mismatch"
    );
    if seal {
        // An exclusive store lock prevents a concurrent local commit during the decision.
        let store = Store::open(&db)?;
        let locked = store.load()?;
        ensure!(
            locked.chain() == state.chain()
                && locked.height() == height
                && locked.root() == state.root(),
            "tip changed before handover"
        );
        let vote = key(&dir.join("vote.arqkey"))?;
        let credentials =
            std::env::var_os("CREDENTIALS_DIRECTORY").context("missing local credentials")?;
        let mut secret = Zeroizing::new(Vec::new());
        File::open(Path::new(&credentials).join("arq-cat5.key"))?
            .take(5025)
            .read_to_end(&mut secret)?;
        ensure!(secret.len() == 5024, "bad Category 5 key size");
        let signer = Endorser {
            journal: &dir.join("signer"),
            seat: me as u8,
            vote: &vote,
            category_secret: &secret,
        };
        let records = signer.endorse(&locked, &legacy, &category)?;
        let tmp = dir.join("handover.next");
        let mut out = File::create(&tmp)?;
        for record in records {
            out.write_all(&record)?;
        }
        out.sync_all()?;
        fs::rename(tmp, dir.join("handover.bin"))?;
        File::open(&dir)?.sync_all()?;
    }
    println!("seat={me} checkpoint={height} root={root_hex} sealed={seal} activated=false");
    Ok(())
}

pub(super) fn assemble(root: &Path) -> Result<()> {
    let dir = root.join("genesis");
    let state = Store::read_snapshot(&dir.join("checkpoint"))?;
    let legacy = exact(&dir.join("voting.bin"), 12 * 1953)?;
    let category = exact(&dir.join("category.bin"), 12 * arq_cat5::SEAT_PK_LEN)?;
    let mut rows = vec![];
    for i in 0..12 {
        let path = dir.join(format!("approvals/seat-{i}.bin"));
        if path.try_exists()? {
            let row = exact(
                &path,
                (1 + 3309 + arq_cat5::VOTE_SIG_SIZE) * if i < 4 { 2 } else { 1 },
            )?;
            ensure!(row[0] == i, "misfiled seat");
            rows.push(row);
        }
    }
    let bytes = arq_local_validator::handoff::assemble(
        &legacy,
        &category,
        &rows,
        state.chain(),
        state.height(),
        state.root(),
    )?;
    let path = dir.join("transition.bin");
    if path.try_exists()? {
        ensure!(
            exact(&path, bytes.len())? == bytes,
            "different transition already present"
        );
    } else {
        let mut f = File::create_new(dir.join("transition.tmp"))?;
        f.write_all(&bytes)?;
        f.sync_all()?;
        fs::hard_link(dir.join("transition.tmp"), &path)?;
        fs::remove_file(dir.join("transition.tmp"))?;
        File::open(&dir)?.sync_all()?;
    }
    arq_local_validator::handoff::verify_file(&path, state.chain(), state.height(), state.root())?;
    println!(
        "endorsers={} first={} activated=false",
        rows.len(),
        state.height() + 1
    );
    Ok(())
}

//! Compiled only into a disposable, re-pinned copy of arq-local-validator.
//! Each slot has one workload manifest entry and one round. No timeout unlock.
use super::*;

fn votes(bus: &Path, ballot: &Ballot, voters: &[Policy]) -> Vec<Attestation> {
    let mut valid = vec![];
    for (i, policy) in voters.iter().enumerate() {
        let phase = recovery::label(ballot);
        if !matches!(recovery::exists(bus, i, phase), Ok(true)) {
            continue;
        }
        let Ok(sig) = recovery::load(bus, i, phase).and_then(|raw| recovery::signature(&raw))
        else {
            continue;
        };
        if arq_crypto::verify(
            policy,
            &ballot.bytes(i as u16),
            arq_consensus::certificates::DOMAIN,
            &sig,
        )
        .is_ok()
        {
            valid.push(Attestation {
                voter: i as u16,
                signature: sig,
            });
        }
    }
    valid
}

pub fn drive(me: usize, h: u64) -> Result<()> {
    ensure!(me < N && h >= 4, "bad slot");
    let root = Path::new(".");
    let dir = root.join(format!("val-{me}"));
    let bus = root.join("rounds").join(h.to_string());
    let store = Store::open(&dir.join("db"))?;
    let mut ledger = store.load()?;
    let chain = ledger.chain();
    ensure!(
        category5::required(chain, h)
            && ledger.height().checked_add(1) == Some(h)
            && hex::encode(chain)
                != concat!(
                    "72fcbbe271667665243fcf28c4c4a15f",
                    "cdd38c7ab7255465b7e9a421a28c817f"
                ),
        "trial chain only"
    );
    let parent = ledger.root();
    let body = candidate_file(&bus.join("candidate.tx"))?;
    let manifest = include_bytes!("schedule.bin");
    let offset = usize::try_from(h - 4)?.checked_mul(32).context("slot")?;
    ensure!(
        manifest.get(offset..).and_then(|b| b.get(..32)) == Some(&hash(&[&body])[..]),
        "candidate outside fixed trial schedule"
    );
    let result = apply_body(&mut ledger, &body, None)?;
    ensure!(result.success && result.height == h, "execution rejected");
    let k = key(&dir.join("vote.arqkey"))?;
    let (_, voters) = roster(root)?;
    ensure!(voters[me] == k.policy(), "wrong signing key");
    let committee = Committee::new(voters.iter().cloned().map(|v| (v, 1)).collect())?;
    let mut journal = Journal::open(&dir.join("signer"), chain, &k.policy())?;
    let mut ballot = Ballot {
        chain,
        set: committee.id(),
        height: h,
        round: 0,
        phase: Phase::Prevote,
        block: Some(archive::block_id(&committee, parent, &result)),
    };
    let prior = journal.recovery_phase(&ballot, me as u16)?;
    for phase in [Phase::Prevote, Phase::Precommit] {
        ballot.phase = phase;
        let label = recovery::label(&ballot);
        // A crash after journaling but before publishing can retry only the same vote.
        if !(phase == Phase::Prevote && prior == Some(Phase::Precommit))
            && (prior.is_none()
                || (phase == Phase::Precommit && prior == Some(Phase::Prevote))
                || !recovery::exists(&bus, me, label)?)
        {
            let vote = journal.sign(&committee, me as u16, &k, &ballot)?;
            let mut raw = vec![];
            vote.signature.encode(&mut raw);
            recovery::persist(&bus, me, label, &raw)?;
        }
        let set = votes(&bus, &ballot, &voters);
        if set.len() < 3 {
            println!("need {label}");
            return Ok(());
        }
        committee.quorum(&ballot, &set)?;
        if phase == Phase::Prevote {
            continue;
        }

        let authority = category5::Authority::default();
        let statement = authority.statement(chain, ballot.round, parent, &result)?;
        if !recovery::exists(&bus, me, "cat5")? {
            let vote = authority.local_vote(me, &statement)?;
            recovery::persist(&bus, me, "cat5", &vote)?;
        }
        let mut extra = vec![];
        for i in 0..N {
            if recovery::exists(&bus, i, "cat5")? {
                let raw = recovery::load(&bus, i, "cat5")?;
                if authority.verify(&statement, i as u8, &raw).is_ok() {
                    extra.push(raw);
                }
            }
        }
        if extra.len() < 3 {
            println!("need cat5");
            return Ok(());
        }
        authority.verify_set(&statement, &extra)?;
        let qc = Certificate {
            ballot: ballot.clone(),
            votes: set,
        };
        archive::save(&dir, &body, &qc, &extra, &[])?;
        let receipt = commit_body(&store, &body, None)?;
        ensure!(
            receipt.root == result.root && receipt.height == h,
            "commit mismatch"
        );
        println!(
            "done {} {} {}",
            hex::encode(receipt.root),
            qc.votes.len(),
            extra.len()
        );
    }
    Ok(())
}

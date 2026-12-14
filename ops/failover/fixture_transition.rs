//! Compiled only inside a new disposable replay fixture, never in the live CLI.
//! All four old keys are siblings of the fixture's eight new keys.
use anyhow::{Result, ensure};
use arq_consensus::certificates::{Ballot, Committee, Phase, signer::Journal};
use arq_crypto::Keys;
use arq_local_validator::handoff::{Endorser, verify_file};
use arq_state::disk::Store;
use arq_types::{Policy, Scheme};
use std::{fs, path::Path};
use zeroize::Zeroizing;
fn main() -> Result<()> {
    let root = Path::new("net");
    let state = Store::read_snapshot(&root.join("genesis"))?;
    let journals = root.join("fixture-retired");
    fs::create_dir(&journals)?;
    let mut legacy = Vec::new();
    let mut category = Vec::new();
    let mut members = Vec::new();
    for i in 0..12 {
        let policy = fs::read(root.join(format!("public/vote-{i}")))?;
        ensure!(policy.len() == 1953 && policy[0] == 1, "fixture key");
        members.push((Policy::new(Scheme::Ml, policy[1..].to_vec())?, 1));
        legacy.extend(policy);
        category.extend(fs::read(root.join(format!("cat{i}/key.pub")))?);
    }
    let old = Committee::new(members[..4].to_vec())?;
    let mut releases = Vec::new();
    let mut accepts = Vec::new();
    // Require three prior signers and eight new ones, without any production key.
    for i in [0u8, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11] {
        let path = journals.join(i.to_string());
        let raw = Zeroizing::new(fs::read(root.join(format!("val-{i}/vote.arqkey")))?);
        let key = Keys::import(&raw)?;
        let secret = Zeroizing::new(fs::read(root.join(format!("cat{i}/arq-cat5.key")))?);
        let mut j = Journal::create(&path, state.chain(), &key.policy())?;
        if i < 4 {
            let b = Ballot {
                chain: state.chain(),
                set: old.id(),
                height: state.height(),
                round: 0,
                phase: Phase::Precommit,
                block: Some(state.root()),
            };
            j.sign(&old, u16::from(i), &key, &b)?;
        }
        drop(j);
        let signer = Endorser {
            seat: i,
            vote: &key,
            category_secret: &secret,
            journal: &path,
        };
        let mut records = signer.endorse(&state, &legacy, &category)?;
        let accept = records.pop().unwrap();
        if i < 4 {
            releases.extend(records.pop().unwrap());
        } else {
            accepts.extend(accept);
        }
        ensure!(
            Journal::open(&path, state.chain(), &key.policy()).is_err(),
            "journal reopened"
        );
    }
    let file = root.join("genesis/transition.bin");
    let mut proof = legacy;
    proof.extend(category);
    proof.extend([3, 8]);
    proof.extend(releases);
    proof.extend(accepts);
    fs::write(&file, proof)?;
    verify_file(&file, state.chain(), state.height(), state.root())?;
    ensure!(
        verify_file(&file, state.chain(), state.height() + 1, state.root()).is_err(),
        "stale height"
    );
    Ok(())
}

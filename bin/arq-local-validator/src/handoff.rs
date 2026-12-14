//! The checkpoint comes from local, finalized state. Endorsements are
//! seat || ML-DSA-65 || ML-DSA-87 || SLH-DSA-SHAKE-256s, in any seat order.
use anyhow::{Result, ensure};
use arq_cat5::{SEAT_PK_LEN, VOTE_SIG_SIZE, verify_handoff_pair};
use arq_consensus::certificates::Committee;
use arq_types::{Id, Policy, Scheme, Signatures, hash};
use std::collections::BTreeSet;

const DOMAIN: &[u8] = b"ARQ_ROSTER_HANDOFF_V1";
pub const CHAIN: &str = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f";
const OLD: [&str; 2] = [
    "7baf5dd8f4a7b9cd8489f1d157a13a0589343a01cb5b0adf84208a219de8c19f",
    "f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a",
];
const NEW: [&str; 2] = [
    "ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101",
    "8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6",
];
const ENTRY: usize = 1 + 3309 + VOTE_SIG_SIZE;
const ML: usize = 1953;

pub struct Proof<'a> {
    pub legacy: &'a [u8],
    pub category: &'a [u8],
    pub release: &'a [u8],
    pub accept: &'a [u8],
}

fn committee(keys: &[Policy]) -> Result<Id> {
    Ok(Committee::new(keys.iter().cloned().map(|key| (key, 1)).collect())?.id())
}

impl Proof<'_> {
    /// Check the pinned 4 -> 12 roster extension at a locally chosen checkpoint.
    /// Block execution, persistence and replay remain separate requirements.
    pub fn verify(&self, chain: Id, height: u64, root: Id) -> Result<()> {
        self.check(chain, height, root, [OLD, NEW]).map(|_| ())
    }

    pub fn check_roster(&self, chain: Id, height: u64, root: Id) -> Result<()> {
        self.payload(chain, height, root, [OLD, NEW]).map(|_| ())
    }

    fn check(&self, chain: Id, height: u64, root: Id, pins: [[&str; 2]; 2]) -> Result<Vec<Policy>> {
        let (payload, keys) = self.payload(chain, height, root, pins)?;
        for (role, (n, min, records)) in [(4, 3, self.release), (12, 8, self.accept)]
            .into_iter()
            .enumerate()
        {
            ensure!(
                records.len() % ENTRY == 0 && (min..=n).contains(&(records.len() / ENTRY)),
                "wrong quorum or framing"
            );
            let mut seen = BTreeSet::new();
            for entry in records.chunks_exact(ENTRY) {
                let seat = entry[0] as usize;
                ensure!(seat < n && seen.insert(seat), "invalid seat");
                let mut msg = payload.clone();
                msg.extend([role as u8, seat as u8]);
                let sig = Signatures::new(Scheme::Ml, entry[1..3310].to_vec())?;
                arq_crypto::verify(&keys[seat], &msg, DOMAIN, &sig)?;
                verify_handoff_pair(
                    &self.category[seat * SEAT_PK_LEN..(seat + 1) * SEAT_PK_LEN],
                    &msg,
                    &entry[3310..],
                )?;
            }
        }
        Ok(keys)
    }

    fn payload(
        &self,
        chain: Id,
        height: u64,
        root: Id,
        pins: [[&str; 2]; 2],
    ) -> Result<(Vec<u8>, Vec<Policy>)> {
        ensure!(
            hex::encode(chain) == CHAIN
                && root != [0; 32]
                && (4..9_007_199_254_740_991).contains(&height),
            "invalid checkpoint"
        );
        ensure!(
            self.legacy.len() == 12 * ML && self.category.len() == 12 * SEAT_PK_LEN,
            "wrong public key lengths"
        );
        let mut keys = Vec::new();
        let mut ml = BTreeSet::new();
        let mut slh = BTreeSet::new();
        for (a, b) in self
            .legacy
            .chunks_exact(ML)
            .zip(self.category.chunks_exact(SEAT_PK_LEN))
        {
            let (m, h) = b.split_at(2592);
            ensure!(
                a[0] == 1 && [&a[1..], m, h].iter().all(|k| k.iter().any(|v| *v != 0)),
                "invalid key"
            );
            ensure!(ml.insert(m) && slh.insert(h), "duplicate Category 5 key");
            keys.push(Policy::new(Scheme::Ml, a[1..].to_vec())?);
        }
        let mut payload = DOMAIN.to_vec();
        payload.extend(chain);
        payload.extend((height + 1).to_le_bytes());
        payload.extend(root);
        for (role, (n, min)) in [(4, 3), (12, 8)].into_iter().enumerate() {
            let set = committee(&keys[..n])?;
            let roster = hash(&[
                b"ARQ_CAT5_ROSTER_V1",
                &chain,
                &self.category[..n * SEAT_PK_LEN],
            ]);
            ensure!(
                [hex::encode(set), hex::encode(roster)] == pins[role],
                "unexpected committee"
            );
            payload.extend(set);
            payload.extend(roster);
            payload.extend([n as u8, min]);
        }
        Ok((payload, keys))
    }
}

/// This library entry point is separate from ordinary block signing. Callers
/// must supply the locally finalized state, with the old proposer stopped.
/// A retained seat produces both roles under a single durable decision.
pub struct Endorser<'a> {
    pub journal: &'a std::path::Path,
    pub seat: u8,
    pub vote: &'a arq_crypto::Keys,
    pub category_secret: &'a [u8],
}

impl Endorser<'_> {
    pub fn endorse(
        &self,
        state: &arq_state::Ledger,
        legacy: &[u8],
        category: &[u8],
    ) -> Result<Vec<Vec<u8>>> {
        let manifest = Proof {
            legacy,
            category,
            release: &[],
            accept: &[],
        };
        self.sign_checked(
            &manifest,
            state.chain(),
            state.height(),
            state.root(),
            [OLD, NEW],
        )
    }

    fn sign_checked(
        &self,
        manifest: &Proof<'_>,
        chain: Id,
        height: u64,
        root: Id,
        pins: [[&str; 2]; 2],
    ) -> Result<Vec<Vec<u8>>> {
        let (payload, policies) = manifest.payload(chain, height, root, pins)?;
        let i = self.seat as usize;
        ensure!(
            i < 12 && policies[i] == self.vote.policy(),
            "wrong local voting policy"
        );
        let public = &manifest.category[i * SEAT_PK_LEN..(i + 1) * SEAT_PK_LEN];
        arq_cat5::check_local_pair(self.category_secret, public)?;
        let retained = i < 4;
        arq_consensus::certificates::signer::Journal::seal_handoff(
            self.journal,
            chain,
            &policies[i],
            height + 1,
            hash(&[&payload, &[self.seat]]),
            retained,
        )?;
        let mut records = Vec::new();
        for role in (if retained { 0 } else { 1 })..=1u8 {
            let mut message = payload.clone();
            message.extend([role, self.seat]);
            let signature = self.vote.sign(&message, DOMAIN)?;
            arq_crypto::verify(&policies[i], &message, DOMAIN, &signature)?;
            let pair = arq_cat5::sign_handoff_pair(&message, self.category_secret)?;
            verify_handoff_pair(public, &message, &pair)?;
            let mut entry = vec![self.seat];
            entry.extend(signature.parts().0);
            entry.extend(pair);
            ensure!(entry.len() == ENTRY, "malformed endorsement");
            records.push(entry);
        }
        Ok(records)
    }
}

/// Offline assembly accepts only the per-seat outputs from the checkpoint barrier.
/// A retained seat always contributes both roles. Verification precedes publication.
pub fn assemble(
    legacy: &[u8],
    category: &[u8],
    rows: &[Vec<u8>],
    chain: Id,
    height: u64,
    root: Id,
) -> Result<Vec<u8>> {
    assemble_checked(legacy, category, rows, chain, height, root, [OLD, NEW])
}

fn assemble_checked(
    legacy: &[u8],
    category: &[u8],
    rows: &[Vec<u8>],
    chain: Id,
    height: u64,
    root: Id,
    pins: [[&str; 2]; 2],
) -> Result<Vec<u8>> {
    ensure!((8..=12).contains(&rows.len()), "missing endorsements");
    let mut records = std::collections::BTreeMap::new();
    for row in rows {
        let &seat = row
            .first()
            .ok_or_else(|| anyhow::anyhow!("empty endorsement"))?;
        ensure!(
            seat < 12 && row.len() == if seat < 4 { 2 * ENTRY } else { ENTRY },
            "wrong endorsement length"
        );
        ensure!(records.insert(seat, row).is_none(), "duplicate endorsement");
    }
    let mut release = Vec::new();
    let mut accept = Vec::new();
    for (seat, row) in records {
        if seat < 4 {
            ensure!(row[ENTRY] == seat, "handover roles disagree");
            release.extend(&row[..ENTRY]);
        }
        accept.extend(&row[row.len() - ENTRY..]);
    }
    Proof {
        legacy,
        category,
        release: &release,
        accept: &accept,
    }
    .check(chain, height, root, pins)?;
    let counts = [(release.len() / ENTRY) as u8, (accept.len() / ENTRY) as u8];
    Ok([legacy, category, &counts, &release, &accept].concat())
}

/// Fixed key arrays followed by two unsigned count bytes and both sets of
/// endorsements. Validate lengths before slicing. Recompute all signed fields.
pub fn verify_file(path: &std::path::Path, chain: Id, height: u64, root: Id) -> Result<()> {
    verified_successor(path, chain, height, root).map(|_| ())
}

pub struct Successor {
    chain: Id,
    height: u64,
    root: Id,
    committee: Id,
    roster: Id,
    legacy: Vec<Policy>,
    category: Vec<u8>,
    boundary: Option<(u64, [Id; 12])>,
}
impl Successor {
    pub fn signer(
        &self,
        dir: &std::path::Path,
        seat: u8,
        key: &arq_crypto::Keys,
    ) -> Result<arq_consensus::certificates::signer::Journal> {
        let (first, seals) = self
            .boundary
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("missing verified boundary"))?;
        let i = usize::from(seat);
        ensure!(
            i < 12 && self.legacy[i] == key.policy(),
            "wrong successor key"
        );
        arq_consensus::certificates::signer::Journal::open_successor(
            dir,
            self.chain,
            &self.legacy[i],
            *first,
            seals[i],
            self.committee,
            u16::from(seat),
        )
    }
}

pub fn verified_successor(
    path: &std::path::Path,
    chain: Id,
    height: u64,
    root: Id,
) -> Result<Successor> {
    use std::io::Read;
    const PREFIX: usize = 12 * (ML + SEAT_PK_LEN) + 2;
    const MAX: usize = PREFIX + 16 * ENTRY;
    let mut bytes = Vec::new();
    let f = std::fs::File::open(path)?;
    ensure!(f.metadata()?.is_file(), "expected regular proof file");
    f.take((MAX + 1) as u64).read_to_end(&mut bytes)?;
    ensure!((PREFIX..=MAX).contains(&bytes.len()), "bad handoff length");
    let (legacy, rest) = bytes.split_at(12 * ML);
    let (category, rest) = rest.split_at(12 * SEAT_PK_LEN);
    let (counts, records) = rest.split_at(2);
    let (old, new) = (counts[0] as usize, counts[1] as usize);
    ensure!((old + new) * ENTRY == records.len(), "bad handoff records");
    let (release, accept) = records.split_at(old * ENTRY);
    let manifest = Proof {
        legacy,
        category,
        release,
        accept,
    };
    let keys = manifest.check(chain, height, root, [OLD, NEW])?;
    let (payload, _) = manifest.payload(chain, height, root, [OLD, NEW])?;
    let seals = std::array::from_fn(|i| hash(&[&payload, &[i as u8]]));
    Ok(Successor {
        boundary: Some((height + 1, seals)),
        chain,
        height,
        root,
        committee: committee(&keys)?,
        roster: hash(&[b"ARQ_CAT5_ROSTER_V1", &chain, category]),
        legacy: keys,
        category: category.to_vec(),
    })
}

/// Verify the two public standby exports against both production roster pins.
/// Can only initialize never-used seats 4..11. No private credential is read.
pub fn standby_group(
    root: &std::path::Path,
    exports: &std::path::Path,
    initialize: bool,
) -> Result<()> {
    use arq_consensus::certificates::signer::Journal;
    use std::fs;
    ensure!(
        root.is_absolute() && root.canonicalize()? == root,
        "invalid group root"
    );
    let start = fs::read_to_string(root.join("start"))?
        .trim()
        .parse::<usize>()?;
    ensure!(matches!(start, 4 | 8), "not a standby group");
    let chain: Id = hex::decode(CHAIN)?
        .try_into()
        .map_err(|_| anyhow::anyhow!("invalid release pin"))?;
    let mut legacy = include_bytes!("../../../bridge/burn-verifier/src/voting-roster.bin").to_vec();
    let mut category = include_bytes!("mainnet/category5-roster.bin").to_vec();
    for group in [1, 2] {
        let data = fs::read(exports.join(format!("public-{group}.bin")))?;
        let size = ML * 2 + SEAT_PK_LEN;
        ensure!(data.len() == 4 * size, "invalid export length");
        for (j, record) in data.chunks_exact(size).enumerate() {
            legacy.extend(&record[..ML]);
            category.extend(&record[2 * ML..]);
            if start == group * 4 {
                let dir = root.join(format!("seat-{}", start + j));
                ensure!(dir.canonicalize()? == dir, "unsafe seat path");
                for (file, expected) in [
                    ("vote.pub", &record[..ML]),
                    ("peer.pub", &record[ML..2 * ML]),
                    ("category/key.pub", &record[2 * ML..]),
                ] {
                    let path = dir.join(file);
                    ensure!(
                        path.canonicalize()? == path && fs::read(path)? == expected,
                        "wrong host public keys"
                    );
                }
            }
        }
    }
    // Validate the roster without creating a checkpoint, endorsement or seal.
    let (_, policies) = Proof {
        legacy: &legacy,
        category: &category,
        release: &[],
        accept: &[],
    }
    .payload(chain, 4, [1; 32], [OLD, NEW])?;
    let marker = root.join("journals.created");
    let dir = |i: usize| root.join(format!("seat-{i}/signer"));
    if initialize {
        for i in start..start + 4 {
            ensure!(!dir(i).try_exists()?, "refusing to replace a journal");
        }
        fs::File::create_new(&marker)?.sync_all()?;
        fs::File::open(root)?.sync_all()?;
        for i in start..start + 4 {
            Journal::create(&dir(i), chain, &policies[i])?;
        }
    }
    let initialized = marker.try_exists()?;
    for i in start..start + 4 {
        ensure!(
            dir(i).try_exists()? == initialized,
            "incomplete initialization"
        );
        if initialized {
            ensure!(dir(i).canonicalize()? == dir(i), "unsafe journal path");
            let journal = Journal::open(&dir(i), chain, &policies[i])?;
            journal.require_fresh_height(1)?;
            ensure!(
                !dir(i).join("execution").try_exists()?,
                "unexpected decision"
            );
        }
    }
    println!(
        "first_seat={start} verified_public_identities=4 initialized={initialized} active=false"
    );
    Ok(())
}

pub mod selection;
mod successor;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn framing() {
        let p = Proof {
            legacy: &[],
            category: &[],
            release: &[],
            accept: &[],
        };
        let chain = hex::decode(CHAIN).unwrap().try_into().unwrap();
        for h in [0, 3, 4, u64::MAX] {
            assert!(p.verify(chain, h, [1; 32]).is_err());
        }
    }
    #[test]
    #[ignore = "requires the two public standby exports in ARQ_STANDBY_DIR"]
    fn standby() {
        let dir = std::path::PathBuf::from(std::env::var_os("ARQ_STANDBY_DIR").unwrap());
        let mut legacy =
            include_bytes!("../../../bridge/burn-verifier/src/voting-roster.bin").to_vec();
        let mut category = include_bytes!("mainnet/category5-roster.bin").to_vec();
        for i in [1, 2] {
            let file = std::fs::read(dir.join(format!("public-{i}.bin"))).unwrap();
            assert_eq!(file.len(), 4 * (2 * ML + SEAT_PK_LEN));
            for seat in file.chunks_exact(2 * ML + SEAT_PK_LEN) {
                legacy.extend_from_slice(&seat[..ML]);
                category.extend_from_slice(&seat[2 * ML..]);
            }
        }
        let p = Proof {
            legacy: &legacy,
            category: &category,
            release: &[],
            accept: &[],
        };
        let chain = hex::decode(CHAIN).unwrap().try_into().unwrap();
        assert_eq!(
            p.verify(chain, 122, [1; 32]).unwrap_err().to_string(),
            "wrong quorum or framing"
        );
    }
    #[test]
    #[ignore = "requires public ARQ_HANDOFF_VECTOR from the JS interop test"]
    fn interop() {
        let bytes = std::fs::read(std::env::var("ARQ_HANDOFF_VECTOR").unwrap()).unwrap();
        let (legacy, rest) = bytes.split_at(12 * ML);
        let (category, rest) = rest.split_at(12 * SEAT_PK_LEN);
        let (release, accept) = rest.split_at(3 * ENTRY);
        let chain = hex::decode(CHAIN).unwrap().try_into().unwrap();
        let root = [0xab; 32];
        let mut p = Proof {
            legacy,
            category,
            release,
            accept,
        };
        assert!(p.verify(chain, 122, root).is_err());
        let keys: Vec<_> = legacy
            .chunks_exact(ML)
            .map(|a| Policy::new(Scheme::Ml, a[1..].to_vec()).unwrap())
            .collect();
        let digests = [4, 12].map(|n| {
            [
                hex::encode(committee(&keys[..n]).unwrap()),
                hex::encode(hash(&[
                    b"ARQ_CAT5_ROSTER_V1",
                    &chain,
                    &category[..n * SEAT_PK_LEN],
                ])),
            ]
        });
        let pins = digests.each_ref().map(|r| r.each_ref().map(String::as_str));
        p.check(chain, 122, root, pins).unwrap();
        assert!(p.check(chain, 123, root, pins).is_err());
        assert!(p.check(chain, 122, [1; 32], pins).is_err());
        p.accept = &accept[ENTRY..];
        assert!(p.check(chain, 122, root, pins).is_err());
        p.accept = accept;
        p.release = &release[1..];
        assert!(p.check(chain, 122, root, pins).is_err());
        let mut bad = release.to_vec();
        bad[ENTRY] = bad[0];
        p.release = &bad;
        assert!(p.check(chain, 122, root, pins).is_err());
        for i in [1, 3310, ENTRY - 1] {
            let mut bad = release.to_vec();
            bad[i] ^= 1;
            let forged = Proof {
                legacy,
                category,
                release: &bad,
                accept,
            };
            assert!(forged.check(chain, 122, root, pins).is_err());
        }
    }

    #[test]
    #[ignore = "requires a local arq-cat5 keygen binary for disposable keys"]
    fn joint_signers() {
        use arq_consensus::certificates::{Ballot, Phase, signer::Journal};
        use arq_crypto::Keys;
        use std::{fs, process::Command};
        let chain: Id = hex::decode(CHAIN).unwrap().try_into().unwrap();
        let keys: Vec<_> = (0..12)
            .map(|_| Keys::generate(Scheme::Ml).unwrap())
            .collect();
        let base = std::env::temp_dir().join(format!(
            "arq-disposable-{}",
            hex::encode(keys[0].policy().address())
        ));
        fs::create_dir(&base).unwrap();
        let mut legacy = Vec::new();
        let mut category = Vec::new();
        let policies: Vec<_> = keys.iter().map(Keys::policy).collect();
        let old = Committee::new(policies[..4].iter().cloned().map(|k| (k, 1)).collect()).unwrap();
        for (i, key) in keys.iter().enumerate() {
            let dir = base.join(i.to_string());
            assert!(
                Command::new(std::env::var_os("ARQ_TEST_KEYGEN").unwrap())
                    .arg("keygen")
                    .arg(&dir)
                    .status()
                    .unwrap()
                    .success()
            );
            key.policy().encode(&mut legacy);
            category.extend(fs::read(dir.join("key.pub")).unwrap());
            let mut j = Journal::create(&dir.join("signer"), chain, &key.policy()).unwrap();
            if i < 4 {
                let b = Ballot {
                    chain,
                    set: old.id(),
                    height: 122,
                    round: 0,
                    phase: Phase::Precommit,
                    block: Some([2; 32]),
                };
                j.sign(&old, i as u16, key, &b).unwrap();
            }
        }
        let digests = [4, 12].map(|n| {
            [
                hex::encode(committee(&policies[..n]).unwrap()),
                hex::encode(hash(&[
                    b"ARQ_CAT5_ROSTER_V1",
                    &chain,
                    &category[..n * SEAT_PK_LEN],
                ])),
            ]
        });
        let pins = digests.each_ref().map(|r| r.each_ref().map(String::as_str));
        let manifest = Proof {
            legacy: &legacy,
            category: &category,
            release: &[],
            accept: &[],
        };
        let root = [0xab; 32];
        let mut release = Vec::new();
        let mut accept = Vec::new();
        for (i, key) in keys.iter().enumerate() {
            let dir = base.join(i.to_string());
            let journal = dir.join("signer");
            let secret = zeroize::Zeroizing::new(fs::read(dir.join("key.sec")).unwrap());
            let signer = Endorser {
                journal: &journal,
                seat: i as u8,
                vote: key,
                category_secret: &secret,
            };
            assert!(
                signer
                    .sign_checked(&manifest, chain, 122, root, [OLD, NEW])
                    .is_err()
            );
            let wrong = Endorser {
                category_secret: &[],
                ..signer
            };
            assert!(
                wrong
                    .sign_checked(&manifest, chain, 122, root, pins)
                    .is_err()
            );
            assert!(Journal::open(&journal, chain, &key.policy()).is_ok());
            let mut records = signer
                .sign_checked(&manifest, chain, 122, root, pins)
                .unwrap();
            accept.extend(records.pop().unwrap());
            if i < 4 {
                release.extend(records.pop().unwrap());
            }
            assert!(records.is_empty());
            assert!(Journal::open(&journal, chain, &key.policy()).is_err());
            assert!(
                signer
                    .sign_checked(&manifest, chain, 122, [1; 32], pins)
                    .is_err()
            );
        }
        let mut rows: Vec<Vec<u8>> = accept
            .chunks_exact(ENTRY)
            .enumerate()
            .map(|(i, row)| {
                if i < 4 {
                    [&release[i * ENTRY..(i + 1) * ENTRY], row].concat()
                } else {
                    row.to_vec()
                }
            })
            .collect();
        rows.reverse();
        let build =
            |rows: &[Vec<u8>]| assemble_checked(&legacy, &category, rows, chain, 122, root, pins);
        let expected = [
            legacy.as_slice(),
            category.as_slice(),
            &[4, 12],
            &release,
            &accept,
        ]
        .concat();
        assert_eq!(build(&rows).unwrap(), expected);
        assert!(build(&rows[..10]).is_err());
        rows[11][ENTRY] ^= 1;
        assert!(build(&rows).is_err());
        rows[11][ENTRY] ^= 1;
        rows[0][50] ^= 1;
        assert!(build(&rows).is_err());
        rows[0] = rows[1].clone();
        assert!(build(&rows).is_err());
        let mut proof = Proof {
            release: &release,
            accept: &accept,
            ..manifest
        };
        proof.check(chain, 122, root, pins).unwrap();
        proof.release = &release[..3 * ENTRY];
        proof.accept = &accept[4 * ENTRY..];
        proof.check(chain, 122, root, pins).unwrap();
        // Restart between every phase, using the same directory as the
        // retired signer. All credentials and roster pins here are disposable.
        let (payload, _) = proof.payload(chain, 122, root, pins).unwrap();
        let seals: [Id; 12] = std::array::from_fn(|i| hash(&[&payload, &[i as u8]]));
        let epoch = Successor {
            chain,
            height: 122,
            root,
            committee: committee(&policies).unwrap(),
            roster: hash(&[b"ARQ_CAT5_ROSTER_V1", &chain, &category]),
            legacy: policies.clone(),
            category: category.clone(),
            boundary: Some((123, seals)),
        };
        let body = b"durable transition";
        let r = arq_state::Receipt {
            height: 123,
            tx_id: hash(&[body]),
            root: [4; 32],
            gas: 42,
            success: true,
            output: vec![],
            events: vec![],
            deployed: None,
        };
        let make = || epoch.candidate(root, body, &r).unwrap();
        let path = |i: usize| base.join(i.to_string()).join("signer");
        let mut locked = vec![];
        for (i, key) in keys.iter().enumerate() {
            let dir = path(i);
            assert!(
                Journal::open_successor(
                    &dir,
                    chain,
                    &key.policy(),
                    123,
                    [9; 32],
                    epoch.committee,
                    i as u16
                )
                .is_err()
            );
            assert!(epoch.signer(&dir, i as u8, &keys[(i + 1) % 12]).is_err());
            let mut j = epoch.signer(&dir, i as u8, key).unwrap();
            assert!(epoch.signer(&dir, i as u8, key).is_err());
            assert!(
                j.bind_execution(chain, &key.policy(), 122, [1; 32], [2; 32])
                    .is_err()
            );
            locked.push((i as u8, make().lock(&mut j, i as u8, key).unwrap()));
        }
        let selected = make().select(&locked).unwrap();
        let mut prevotes = vec![];
        for (i, key) in keys.iter().enumerate() {
            let mut j = epoch.signer(&path(i), i as u8, key).unwrap();
            prevotes.push(selected.vote(&mut j, i as u8, key, None).unwrap());
        }
        for (i, key) in keys.iter().enumerate() {
            let dir = path(i);
            let mut j = epoch.signer(&dir, i as u8, key).unwrap();
            assert!(
                selected
                    .vote(&mut j, i as u8, key, Some(&prevotes[..7]))
                    .is_err()
            );
            selected
                .vote(&mut j, i as u8, key, Some(&prevotes))
                .unwrap();
            drop(j);
            assert!(Journal::open(&dir, chain, &key.policy()).is_err());
            assert!(
                Journal::seal_handoff(&dir, chain, &key.policy(), 123, seals[i], i < 4).is_err()
            );
            let mut j = epoch.signer(&dir, i as u8, key).unwrap();
            assert!(selected.vote(&mut j, i as u8, key, None).is_err());
            selected
                .vote(&mut j, i as u8, key, Some(&prevotes))
                .unwrap();
        }
        proof.accept = &accept[5 * ENTRY..];
        assert!(proof.check(chain, 122, root, pins).is_err());
        fs::remove_dir_all(base).unwrap();
    }
}

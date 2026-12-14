//! The checkpoint comes from local, finalized state. Endorsements are
//! seat || ML-DSA-65 || ML-DSA-87 || SLH-DSA-SHAKE-256s, in any seat order.
use anyhow::{Result, ensure};
use arq_cat5::{SEAT_PK_LEN, VOTE_SIG_SIZE, verify_handoff_pair};
use arq_consensus::certificates::Committee;
use arq_types::{Id, Policy, Scheme, Signatures, hash};
use std::collections::BTreeSet;

const DOMAIN: &[u8] = b"ARQ_ROSTER_HANDOFF_V1";
const CHAIN: &str = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f";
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
        self.check(chain, height, root, [OLD, NEW])
    }

    fn check(&self, chain: Id, height: u64, root: Id, pins: [[&str; 2]; 2]) -> Result<()> {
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
        Ok(())
    }
}

/// Fixed key arrays followed by two unsigned count bytes and both sets of
/// endorsements. Validate lengths before slicing. Recompute all signed fields.
pub fn verify_file(path: &std::path::Path, chain: Id, height: u64, root: Id) -> Result<()> {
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
    Proof {
        legacy,
        category,
        release,
        accept,
    }
    .verify(chain, height, root)
}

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
}

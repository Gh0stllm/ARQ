// Offline historical certificate, with pinned ordered public fixtures.
// Never accept a caller-supplied subset as the full certificate.
use crate::{statement, wots::Wots};
use sha2::{Digest, Sha256};
use std::{fs, path::Path};
pub fn fused(dir: &Path, pilot: bool) -> Wots {
    let mut all = Vec::new();
    let mut common = None;
    let mut mask = 0u16;
    for (index, pin) in statement::HASHES.iter().enumerate() {
        let raw = fs::read(dir.join(format!("statement-{index}.bin"))).unwrap();
        assert_eq!(hex::encode(Sha256::digest(&raw)), *pin);
        assert_eq!(raw.len(), 47211);
        let msg = &raw[64..267];
        assert_eq!(&msg[81..89], &100000u64.to_le_bytes());
        assert_eq!(
            common.get_or_insert_with(|| msg[..202].to_vec()),
            &msg[..202]
        );
        let seat = msg[202];
        assert!(seat < 12);
        assert_eq!(mask & (1 << seat), 0);
        mask |= 1 << seat;
        let schedule = statement::build(&raw, pilot);
        assert!(schedule.0[0].first && schedule.0.last().unwrap().end.is_some());
        all.extend(schedule.0);
    }
    assert_eq!(mask, 0xf0f);
    Wots(all)
}

use anyhow::{ensure, Result};
use sha3::{Digest, Sha3_256};
const SHA3: &str = "2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1";
fn hash(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha3_256::new();
    for part in parts {
        h.update(part);
    }
    h.finalize().into()
}
include!(concat!(env!("OUT_DIR"), "/module.rs"));

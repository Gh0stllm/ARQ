//! The same Category 5 statement binds both the exact signed
//! payment bytes and the receipt commitment. No AI execution in consensus.
use super::*;

// Only the small native format is eligible on mainnet from this height.
pub const FIRST: u64 = 61_160;
pub const SMALL: &[u8] = b"ARQ_QWEN_PAY_1";
pub const LARGE: &[u8] = b"ARQ_QWEN_PAY_2";
#[cfg(feature = "evm-trial")]
pub const EVM: &[u8] = b"ARQ_QWEN_PAY_E";
pub const EXTRA: usize = SMALL.len() + 41;

pub fn large(body: &[u8]) -> bool {
    #[cfg(feature = "evm-trial")]
    if body.starts_with(EVM) {
        return true;
    }
    body.starts_with(LARGE)
}

pub fn is_shared(body: &[u8]) -> bool {
    body.starts_with(SMALL) || large(body)
}

// The original batch codec, byte bounds and payment count limits still apply.
// Only a single wrapper is legal. Trial EVM funding and empty batches are excluded.
pub fn split(body: &[u8]) -> Result<(&[u8], &[u8])> {
    let limit = if large(body) { MAX_BYTES } else { 60_000 };
    ensure!(is_shared(body) && body.len() <= limit, "invalid shared body");
    let header = body.get(SMALL.len()..EXTRA).context("short commitment")?;
    let n = u32::from_le_bytes(header[5..9].try_into()?);
    ensure!(
        header.starts_with(b"ARQQ1") && (1..=10_000).contains(&n) && header[9..] != [0; 32],
        "invalid Qwen commitment"
    );
    let inner = &body[EXTRA..];
    #[cfg(feature = "evm-trial")]
    if body.starts_with(EVM) {
        let entries = inner.strip_prefix(EVM_TAG).context("expected trial EVM")?;
        ensure!(entries.starts_with(b"[{"), "expected nonempty EVM batch");
        return Ok((header, inner));
    }
    let tag = if body.starts_with(SMALL) { TAG } else { TAG_V2 };
    ensure!(inner.starts_with(tag), "wrong payment format");
    Ok((header, inner))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn framing() {
        let mut header = [1u8; 41];
        header[..5].copy_from_slice(b"ARQQ1");
        header[5..9].copy_from_slice(&10_000u32.to_le_bytes());
        let raw = [SMALL, &header, TAG, &[1]].concat();
        let (h, inner) = split(&raw).unwrap();
        assert_eq!(h, header);
        assert_eq!(inner, [TAG, &[1]].concat());
        for i in 0..EXTRA {
            assert!(split(&raw[..i]).is_err());
        }
        assert!(split(&[SMALL, &header, &raw].concat()).is_err());
        assert!(split(&[LARGE, &header, TAG].concat()).is_err());
        assert!(split(&[SMALL, &header, TAG_V2].concat()).is_err());
        assert!(split(&[SMALL, &header, TAG, &vec![0; 60_000]].concat()).is_err());
        for n in [0u32, 10001, u32::MAX] {
            header[5..9].copy_from_slice(&n.to_le_bytes());
            assert!(split(&[SMALL, &header, TAG].concat()).is_err());
        }
        header[5..9].copy_from_slice(&1u32.to_le_bytes());
        header[9..].fill(0);
        assert!(split(&[SMALL, &header, TAG].concat()).is_err());
    }
}

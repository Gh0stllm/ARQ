use super::*;

#[cfg(any(feature = "qwen-trial", feature = "qwen-mainnet"))]
#[path = "batch_qwen.rs"]
pub mod qwen;

pub const TAG: &[u8] = b"ARQ_TRANSFER_BATCH_V1";

#[cfg(feature = "evm-trial")]
pub use arq_evm::TAG as EVM_TAG;
#[cfg(feature="evm-mainnet")]
pub use arq_evm::live::TAG as LIVE_TAG;
pub const TAG_V2: &[u8] = b"ARQ_TRANSFER_BATCH_V2";
pub const MAX_TRANSFERS: usize = 10_000;
pub const MAX_BYTES: usize = 36_000_000;

// The original u8 encoding and its three-entry bound stay unchanged.
pub fn transfers(body: &[u8]) -> Result<Vec<Envelope>> {
    let (mut input, count) = if let Some(raw) = body.strip_prefix(TAG_V2) {
        ensure!(body.len() <= MAX_BYTES, "oversized V2 batch");
        let mut input = Reader(raw);
        let n = u16::from_le_bytes(input.array()?) as usize;
        ensure!((4..=MAX_TRANSFERS).contains(&n), "invalid V2 size");
        (input, n)
    } else {
        ensure!(body.len() <= 60_000, "batch exceeds proposal limit");
        let mut input = Reader(body.strip_prefix(TAG).context("wrong batch tag")?);
        let n = input.byte()? as usize;
        ensure!((1..=3).contains(&n), "invalid batch size");
        (input, n)
    };
    let mut entries = Vec::with_capacity(count);
    for _ in 0..count {
        let bytes = input.blob(60_000)?;
        let entry = Envelope::decode(&bytes)?;
        ensure!(
            matches!(entry.tx.action, Action::Transfer(..)),
            "expected native transfer"
        );
        // Envelope::decode checks canonical encoding and consumes the entire entry.
        entries.push(entry);
    }
    input.finish()?;
    Ok(entries)
}

// Only this module can construct a verified entry. Transfers cannot change
// authorization policies, so signatures can be checked on the pre-block ledger.
// Balances, policy versions, fees, expiry and nonces are still checked in order.
pub(super) struct Verified<'a>(&'a Envelope);
impl<'a> Verified<'a> {
    pub(super) fn envelope(&self) -> &'a Envelope {
        self.0
    }
}
fn validate<'a>(
    ledger: &Ledger,
    entries: &'a [Envelope],
    height: u64,
) -> Result<Vec<Verified<'a>>> {
    let domain = if uses_wrapped_gas(ledger.chain, height) {
        arq_types::WGH0ST_GAS_DOMAIN
    } else {
        TX_DOMAIN
    };
    let workers = if entries.len() < 128 { 1 } else { 2 };
    let check = |chunk: &'a [Envelope]| -> Result<Vec<Verified<'a>>> {
        chunk
            .iter()
            .map(|e| {
                let t = &e.tx;
                ensure!(
                    matches!(t.action, Action::Transfer(..))
                        && t.chain == ledger.chain
                        && t.expiry >= height,
                    "invalid transfer"
                );
                let p = ledger
                    .accounts
                    .get(&t.sender)
                    .and_then(|a| a.policy.as_ref())
                    .context("unregistered sender")?;
                verify(p, &t.signing_input()?, domain, &e.auth)?;
                Ok(Verified(e))
            })
            .collect()
    };
    if workers == 1 {
        return check(entries);
    }
    std::thread::scope(|scope| {
        let (left, right) = entries.split_at(entries.len() / 2);
        let first = scope.spawn(move || check(left));
        let rest = check(right);
        let mut verified = first
            .join()
            .map_err(|_| anyhow::anyhow!("verification worker failed"))??;
        verified.extend(rest?);
        Ok(verified)
    })
}

impl Ledger {
    #[cfg(feature = "evm-trial")]
    pub fn evm_view(&self, request: Option<&str>) -> Result<String> {
        ensure!(!self.evm.is_empty(), "EVM not initialized");
        match request {
            Some(req) => arq_evm::simulate(&self.evm, self.height, req),
            None => Ok(std::str::from_utf8(&self.evm)?.to_owned()),
        }
    }

    pub fn apply_transfer_batch(&mut self, body: &[u8]) -> Result<Receipt> {
        #[cfg(any(feature = "qwen-trial", feature = "qwen-mainnet"))]
        if qwen::is_shared(body) {
            if hex::encode(self.chain) == deposit::MAINNET {
                ensure!(cfg!(feature = "qwen-mainnet") && self.height >= qwen::FIRST - 1
                        && body.starts_with(qwen::SMALL), "inactive mainnet Qwen format");
            } else {
                ensure!(cfg!(feature = "qwen-trial"), "Qwen trial disabled");
            }
            let (_, payments) = qwen::split(body)?;
            // split accepts only unwrapped payment formats, so depth is one.
            let mut r = self.apply_transfer_batch(payments)?;
            r.tx_id = hash(&[body]);
            return Ok(r);
        }
        #[cfg(feature = "ai-trial")]
        if body.starts_with(crate::ai::TAG) {return self.apply_ai(body);}
        #[cfg(all(feature="ai-trial",feature="evm-trial",not(feature="qwen-execution-trial")))]
        ensure!(self.ai.is_none() || !body.starts_with(arq_evm::TAG), "separate trial networks required");
        #[cfg(feature="evm-mainnet")]
        if body.starts_with(crate::gpt2::TAG) {return self.archive_batch(body);}
        #[cfg(feature="evm-mainnet")]
        if body.starts_with(LIVE_TAG) {return self.apply_live(body);}
        #[cfg(feature = "evm-trial")]
        if body.starts_with(arq_evm::TAG) {
            ensure!(hex::encode(self.chain) != deposit::MAINNET, "EVM staging only");
            let height = self.height.checked_add(1).context("height exhausted")?;
            let (next, gas) = arq_evm::execute(self.chain, height, self.root(), &self.evm, body)?;
            self.height = height;
            self.evm = next;
            return Ok(Receipt {
                height, tx_id: hash(&[body]), gas, success: true, root: self.root(),
                output: vec![], events: vec![], deployed: None,
            });
        }
        let entries = transfers(body)?;
        let height = self.height.checked_add(1).context("height exhausted")?;
        let mut next = self.clone();
        let mut gas = 0u64;
        for entry in validate(self, &entries, height)? {
            let receipt = next.apply_at(Input::Batch(entry), height)?;
            ensure!(receipt.success, "batch transfer failed");
            gas = gas.checked_add(receipt.gas).context("batch gas overflow")?;
        }
        let receipt = Receipt {
            height,
            tx_id: hash(&[body]),
            gas,
            success: true,
            root: next.root(),
            output: vec![],
            events: vec![],
            deployed: None,
        };
        *self = next;
        Ok(receipt)
    }
}

/// Preserve wallet order and the exact signed envelopes. Ledger validation
/// still runs against a single height before the candidate is published.
pub fn pack(signed: &[Vec<u8>]) -> Result<Vec<u8>> {
    ensure!(
        (1..=MAX_TRANSFERS).contains(&signed.len()),
        "invalid transfer count"
    );
    let legacy = signed.len() <= 3;
    let limit = if legacy { 60_000 } else { MAX_BYTES };
    let mut out = if legacy {
        TAG.to_vec()
    } else {
        TAG_V2.to_vec()
    };
    if legacy {
        out.push(signed.len() as u8)
    } else {
        out.extend((signed.len() as u16).to_le_bytes())
    }
    for bytes in signed {
        ensure!(
            bytes.len() <= 60_000 && out.len() + 4 + bytes.len() <= limit,
            "oversized batch"
        );
        let entry = Envelope::decode(bytes)?;
        ensure!(
            matches!(entry.tx.action, Action::Transfer(..)),
            "expected native transfer"
        );
        out.extend((bytes.len() as u32).to_le_bytes());
        out.extend(bytes);
    }
    Ok(out)
}

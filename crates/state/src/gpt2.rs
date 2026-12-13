//! Bounded, atomic batches of signed calls to the deployed GPT-2 archive.
//! Uses the normal single-transaction signature, VM, nonce and fee checks.
use super::*;
pub const TAG: &[u8] = b"ARQ_GPT2_BATCH_V1";
pub const CONTRACT: &str = "1af239e8d29debfaccd4acf09cfb252a8c0625714ff4ed3557bed1bd63ae1a35";
pub const SHA3: &str = "2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1";
pub const LIMIT: usize = 6_000_000;
pub const PARTS: usize = 2323;

impl Ledger {
    pub(super) fn archive_batch(&mut self, body: &[u8]) -> Result<Receipt> {
        ensure!(
            hex::encode(self.chain) == deposit::MAINNET
                && self.height >= 59185
                && body.len() <= LIMIT,
            "invalid archive batch"
        );
        let mut reader = Reader(body.strip_prefix(TAG).context("wrong tag")?);
        let count = u16::from_le_bytes(reader.array()?) as usize;
        ensure!((1..=96).contains(&count), "bad upload count");
        let height = self.height.checked_add(1).context("height exhausted")?;
        let mut next = self.clone();
        let mut gas = 0u64;
        for _ in 0..count {
            let e = Envelope::decode(&reader.blob(60000)?)?;
            let Action::Call {
                contract,
                value: 0,
                args,
            } = &e.tx.action
            else {
                bail!("expected zero value model call")
            };
            ensure!(
                hex::encode(contract) == CONTRACT && args.len() >= 5 && e.tx.gas_limit <= 210000,
                "wrong archive call"
            );
            let index = u32::from_le_bytes(args[..4].try_into()?) as usize;
            ensure!(
                index < PARTS && args.len() == 4 + if index == PARTS - 1 { 6426 } else { 55000 },
                "bad chunk"
            );
            // The deployed contract checks caller and the next index against its slots.
            let r = next.apply_at(Input::Single(&e), height)?;
            ensure!(
                r.success && r.output == ((index + 1) as u32).to_le_bytes(),
                "archive contract rejected chunk"
            );
            gas = gas.checked_add(r.gas).context("batch gas overflow")?;
        }
        reader.finish()?;
        let r = Receipt {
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
        Ok(r)
    }
}

mod model;
const RUN: &[u8] = b"ARQ_GPT2_RUN_V1";
const PATH: &str =
    "/opt/arq-chain/models/2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1.bin";
impl Ledger {
    // Reserve a single top-level native entry point at the archive address.
    // No VM subcalls and no displacement of existing WASM operations.
    pub(super) fn inference(
        &self,
        tx: &arq_types::Transaction,
        budget: u64,
    ) -> Result<Option<(Outcome, World, Option<Id>)>> {
        let Action::Call {
            contract,
            value,
            args,
        } = &tx.action
        else {
            return Ok(None);
        };
        if !args.starts_with(RUN)
            || self.height <= 59185
            || hex::encode(self.chain) != deposit::MAINNET
            || hex::encode(contract) != CONTRACT
        {
            return Ok(None);
        }
        let account = self.accounts.get(contract).context("GPT-2 unavailable")?;
        let mut c = account.contract.clone().context("GPT-2 archive missing")?;
        ensure!(
            *value == 0 && c.slots.get(&[1; 32]) == Some(&tx.sender),
            "publisher-only inference"
        );
        ensure!(
            hex::encode(c.slots.get(&[2; 32]).context("missing GPT-2 digest")?) == SHA3,
            "wrong GPT-2 digest"
        );
        let mut complete = [0; 32];
        complete[..4].copy_from_slice(&(PARTS as u32).to_le_bytes());
        ensure!(
            c.slots.get(&[3; 32]) == Some(&complete),
            "incomplete GPT-2 archive"
        );
        let mut r = Reader(&args[RUN.len()..]);
        let count = usize::from(r.byte()?);
        let n = usize::from(r.byte()?);
        ensure!(
            count > 0 && count <= 4 && n > 0 && n + count <= 10,
            "invalid request length"
        );
        let mut tokens = Vec::with_capacity(n);
        for _ in 0..n {
            tokens.push(u32::from_le_bytes(r.array()?));
        }
        r.finish()?;
        let gas = 80000 * (n + count - 1) as u64 + 30000 * count as u64;
        ensure!(gas <= budget, "insufficient inference gas");
        let output = model::run(std::path::Path::new(PATH), &tokens, count)?;
        // Receipts are auxiliary. Persist the output commitment and generated IDs
        // in state so the certificate authenticates both.
        let slots = std::sync::Arc::make_mut(&mut c.slots);
        slots.insert([4; 32], hash(&[b"ARQ_GPT2_RESULT_V1", args, &output]));
        let mut ids = [0; 32];
        ids[0] = count as u8;
        for (i, pair) in output[b"ARQ_GPT2_OUTPUT_V1".len()..]
            .chunks_exact(36)
            .enumerate()
        {
            ids[1 + 4 * i..5 + 4 * i].copy_from_slice(&pair[..4]);
        }
        slots.insert([5; 32], ids);
        Ok(Some((
            Outcome {
                gas,
                success: true,
                output,
                events: vec![],
            },
            World::from([(*contract, (account.balance, c))]),
            None,
        )))
    }
}

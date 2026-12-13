//! Staging-only, single-flight transformer. No network requests or wall clock
//! enter the transition. A signed request buys a fixed number of positions.
use super::*;
use std::{io::Read, sync::Arc};
#[path = "gpt2/model.rs"]
#[allow(dead_code)]
mod model;

pub const TAG: &[u8] = b"ARQ_AI_STEP_V1";
pub(crate) const STATE: &[u8] = b"ARQ_AI_STATE_V1";
const BEGIN: &[u8] = b"ARQ_AI_OPEN_V1";
const SHA3: &str = "2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1";
const MODEL: usize = 127716426;
const CHUNK: usize = 20;
const PROMPT: usize = 12;
const OUTPUT: usize = 100;
const STRIDE: usize = 12 * 2 * 768 * 8;
const VOCAB: u32 = 50257;

// KV is canonical ledger state, not trusted accelerator state. Old queries
// are never used again. The newest output is fed back on the next step.
#[derive(Clone)]
pub(super) struct Job {
    request: Id,
    limit: u8,
    prompt: Vec<u32>,
    generated: Vec<u32>,
    scores: Id,
    kv: Arc<[u8]>,
    kv_hash: Id,
}
fn tokens(r: &mut Reader<'_>, max: usize) -> Result<Vec<u32>> {
    let n = r.byte()? as usize;
    ensure!((1..=max).contains(&n), "invalid token count");
    (0..n)
        .map(|_| {
            let id = u32::from_le_bytes(r.array()?);
            ensure!(id < VOCAB, "invalid token");
            Ok(id)
        })
        .collect()
}
impl Job {
    fn finished(&self) -> bool {
        self.generated.len() == self.limit as usize
    }
    fn header(&self) -> Vec<u8> {
        let mut v = STATE.to_vec();
        v.extend(self.request);
        v.push(self.limit);
        for ids in [&self.prompt, &self.generated] {
            v.push(ids.len() as u8);
            for id in ids {
                v.extend(id.to_le_bytes());
            }
        }
        v.extend(self.scores);
        v
    }
    pub(super) fn root(&self, base: Id) -> Id {
        hash(&[
            b"ARQ_AI_COMMIT_V1",
            &base,
            SHA3.as_bytes(),
            &self.header(),
            &self.kv_hash,
        ])
    }
    pub(super) fn write(&self, b: &mut Vec<u8>) {
        b.extend(self.header());
        b.extend((self.kv.len() as u32).to_le_bytes());
        b.extend_from_slice(&self.kv);
    }
    pub(super) fn read(r: &mut Reader<'_>) -> Result<Self> {
        ensure!(r.take(STATE.len())? == STATE, "invalid AI state");
        let request = r.array()?;
        let limit = r.byte()?;
        ensure!((1..=OUTPUT as u8).contains(&limit), "bad output limit");
        let prompt = tokens(r, PROMPT)?;
        let generated = tokens(r, limit as usize)?;
        let scores = r.array()?;
        let done = generated.len() == limit as usize;
        ensure!(done || generated.len() % CHUNK == 0, "bad resume point");
        let n = if done {
            0
        } else {
            (prompt.len() + generated.len() - 1) * STRIDE
        };
        ensure!(
            u32::from_le_bytes(r.array()?) as usize == n,
            "bad KV length"
        );
        let kv: Arc<[u8]> = r.take(n)?.into();
        let kv_hash = hash(&[&kv]);
        Ok(Self {
            request,
            limit,
            prompt,
            generated,
            scores,
            kv,
            kv_hash,
        })
    }
    fn advance(&mut self, b: &[u8]) -> Result<Vec<u8>> {
        let mut net = model::Net::parse(b)?;
        let mut cache = Reader(&self.kv);
        let mut pos = self.kv.len() / STRIDE;
        for layer in &mut net.kv {
            for _ in 0..pos {
                let mut v = vec![0; 768];
                for _ in 0..1536 {
                    v.push(i64::from_le_bytes(cache.array()?));
                }
                layer.push(v);
            }
        }
        cache.finish()?;
        let mut last = if let Some(&id) = self.generated.last() {
            id
        } else {
            for &id in &self.prompt[..self.prompt.len() - 1] {
                net.step(id as usize, pos);
                pos += 1;
            }
            *self.prompt.last().unwrap()
        };
        let mut output = Vec::new();
        for _ in 0..CHUNK.min(self.limit as usize - self.generated.len()) {
            let state = net.step(last as usize, pos);
            let logits = net.linear(&state, 0);
            let mut best = 0;
            let mut row = Vec::with_capacity(50257 * 4);
            for (i, &v) in logits.iter().enumerate() {
                if v > logits[best] {
                    best = i;
                }
                row.extend(i32::try_from(v)?.to_be_bytes());
            }
            last = best as u32;
            self.generated.push(last);
            pos += 1;
            let digest = hash(&[&row]);
            self.scores = hash(&[&self.scores, &last.to_le_bytes(), &digest]);
            output.extend(last.to_le_bytes());
            output.extend(digest);
        }
        let mut cache = Vec::new();
        if !self.finished() {
            cache.reserve(pos * STRIDE);
            for layer in &net.kv {
                for v in layer {
                    for value in &v[768..] {
                        cache.extend(value.to_le_bytes());
                    }
                }
            }
        }
        self.kv_hash = hash(&[&cache]);
        self.kv = cache.into();
        Ok(output)
    }
}
impl Ledger {
    fn open_ai(&mut self, raw: &[u8], height: u64) -> Result<(Job, u64)> {
        ensure!(self.ai.as_ref().is_none_or(Job::finished), "AI slot busy");
        let e = Envelope::decode(raw)?;
        let tx = &e.tx;
        let Action::Call {
            contract,
            value: 0,
            args,
        } = &tx.action
        else {
            bail!("expected zero-value AI call")
        };
        ensure!(
            hex::encode(contract) == SHA3 && tx.chain == self.chain && tx.expiry >= height,
            "bad AI domain"
        );
        let mut r = Reader(args.strip_prefix(BEGIN).context("invalid AI command")?);
        let limit = r.byte()?;
        ensure!((1..=OUTPUT as u8).contains(&limit), "invalid limit");
        let prompt = tokens(&mut r, PROMPT)?;
        r.finish()?;
        let payer = self
            .accounts
            .get_mut(&tx.sender)
            .context("unknown sender")?;
        let policy = payer.policy.as_ref().context("unregistered sender")?;
        ensure!(
            payer.nonce == tx.nonce && payer.version == tx.policy_version,
            "stale AI request"
        );
        // Separate, signed, trial-only maximum. No change to MAX_GAS for other actions.
        let fee = 100_000 + 80_000 * (prompt.len() as u64 - 1) + 110_000 * u64::from(limit);
        ensure!(
            tx.max_fee_per_gas == 1 && tx.gas_limit == fee && payer.balance >= fee.into(),
            "AI fee mismatch"
        );
        verify(policy, &tx.signing_input()?, TX_DOMAIN, &e.auth)?;
        payer.nonce = payer.nonce.checked_add(1).context("nonce exhausted")?;
        payer.balance -= u128::from(fee);
        self.fees = self.fees.checked_add(fee.into()).context("fee overflow")?;
        let request = hash(&[raw]);
        Ok((
            Job {
                request,
                limit,
                prompt,
                generated: vec![],
                scores: hash(&[BEGIN, &request]),
                kv: Arc::from([]),
                kv_hash: hash(&[&[]]),
            },
            fee,
        ))
    }
    pub(super) fn apply_ai(&mut self, body: &[u8]) -> Result<Receipt> {
        ensure!(
            hex::encode(self.chain) != deposit::MAINNET && self.height >= 4 && body.len() <= 60000,
            "staging only"
        );
        #[cfg(any(feature = "evm-trial", feature = "evm-mainnet"))]
        ensure!(self.evm.is_empty(), "separate trial networks required");
        let height = self.height.checked_add(1).context("height overflow")?;
        let mut r = Reader(body.strip_prefix(TAG).context("wrong AI tag")?);
        ensure!(
            r.array::<32>()? == self.chain && r.u64()? == height && r.array::<32>()? == self.root(),
            "wrong AI parent"
        );
        let mut next = self.clone();
        let (mut job, mut gas) = match r.byte()? {
            0 => next.open_ai(&r.blob(48000)?, height)?,
            1 => {
                let current = next.ai.take().context("no AI request")?;
                ensure!(
                    !current.finished()
                        && r.array::<32>()? == current.request
                        && r.byte()? as usize == current.generated.len(),
                    "stale AI cursor"
                );
                (current, 0)
            }
            _ => bail!("invalid AI operation"),
        };
        let payments = r.blob(60000)?;
        r.finish()?;
        if !payments.is_empty() {
            ensure!(payments.starts_with(batch::TAG), "expected V1 payments");
            gas = gas
                .checked_add(next.apply_transfer_batch(&payments)?.gas)
                .context("gas overflow")?;
        }
        next.height = height;
        let path = std::env::var_os("ARQ_TRIAL_MODEL").context("no model file")?;
        let mut image = Vec::with_capacity(MODEL + 1);
        std::fs::File::open(path)?
            .take((MODEL + 1) as u64)
            .read_to_end(&mut image)?;
        let output = job.advance(&image)?;
        next.ai = Some(job);
        let receipt = Receipt {
            height,
            tx_id: hash(&[body]),
            root: next.root(),
            gas,
            success: true,
            output,
            events: vec![],
            deployed: None,
        };
        *self = next;
        Ok(receipt)
    }
    pub fn ai_view(&self) -> String {
        let Some(j) = &self.ai else {
            return "active=false".into();
        };
        let ids = |v: &[u32]| v.iter().map(u32::to_string).collect::<Vec<_>>().join(",");
        format!(
            "active={} request={} limit={} prompt={} tokens={} scores={} kv_bytes={}",
            !j.finished(),
            hex::encode(j.request),
            j.limit,
            ids(&j.prompt),
            ids(&j.generated),
            hex::encode(j.scores),
            j.kv.len()
        )
    }
}

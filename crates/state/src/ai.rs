//! Staging-only, single-flight transformer. No network requests or wall clock
//! enter the transition. A signed request buys a fixed number of positions.
use super::*;
use std::{io::Read, sync::Arc};
#[path = "gpt2/model.rs"]
#[allow(dead_code)]
mod model;

#[cfg(not(feature = "ai-fast-trial"))]
pub const TAG: &[u8] = b"ARQ_AI_STEP_V1";
#[cfg(feature = "ai-fast-trial")]
pub const TAG: &[u8] = b"ARQ_AI_STEP_H1";
#[cfg(not(feature = "ai-fast-trial"))]
pub(crate) const STATE: &[u8] = b"ARQ_AI_STATE_V1";
#[cfg(feature = "ai-fast-trial")]
pub(crate) const STATE: &[u8] = b"ARQ_AI_STATE_H1";
#[cfg(not(feature = "ai-fast-trial"))]
const BEGIN: &[u8] = b"ARQ_AI_OPEN_V1";
#[cfg(feature = "ai-fast-trial")]
const BEGIN: &[u8] = b"ARQ_AI_OPEN_H1";
const SHA3: &str = "2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1";
const MODEL: usize = 127716426;
#[cfg(not(feature = "ai-fast-trial"))]
const CHUNK: usize = 20;
#[cfg(feature = "ai-fast-trial")]
const CHUNK: usize = 100;
const PROMPT: usize = 12;
#[cfg(not(feature = "ai-fast-trial"))]
const OUTPUT: usize = 100;
#[cfg(feature = "ai-fast-trial")]
const OUTPUT: usize = 200;
const STRIDE: usize = 12 * 2 * 768 * 8;
const VOCAB: u32 = 50257;

// KV is canonical ledger state, not trusted accelerator state. Old queries
// are never used again. The newest output is fed back on the next step.
#[derive(Clone)]
pub(super) struct Job {
    varied: bool,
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
    read_ids(r, n, max)
}
fn read_ids(r: &mut Reader<'_>, n: usize, max: usize) -> Result<Vec<u32>> {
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
        // H1 prompt lengths use at most four bits. Only H2 marks the high bit.
        for (ids, marker) in [
            (&self.prompt, if self.varied { 128 } else { 0 }),
            (&self.generated, 0),
        ] {
            v.push(ids.len() as u8 | marker);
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
        let size = r.byte()?;
        let varied = size & 128 != 0;
        ensure!(
            !varied || cfg!(feature = "ai-fast-trial"),
            "unexpected H2 state"
        );
        let prompt = read_ids(r, (size & 127) as usize, PROMPT)?;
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
            varied,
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
            let digest = hash(&[&row]);
            last = if self.varied {
                let mut history = self.prompt.clone();
                history.extend_from_slice(&self.generated);
                let seed = hash(&[b"ARQ_AI_PICK_H2", &self.scores, &digest]);
                choose(&logits, &history, u64::from_le_bytes(seed[..8].try_into()?))
            } else {
                best as u32
            };
            self.generated.push(last);
            pos += 1;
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
        let varied = cfg!(feature = "ai-fast-trial") && args.starts_with(b"ARQ_AI_OPEN_H2");
        let domain: &[u8] = if varied { b"ARQ_AI_OPEN_H2" } else { BEGIN };
        let mut r = Reader(args.strip_prefix(domain).context("invalid AI command")?);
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
                varied,
                request,
                limit,
                prompt,
                generated: vec![],
                scores: hash(&[domain, &request]),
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

#[cfg(test)]
mod tests {
    use super::*;
    use arq_crypto::Keys;
    use arq_types::Transaction;

    fn request(limit: u8, token: u32, fee: u64) -> Result<(Ledger, Vec<u8>)> {
        let key = Keys::generate(Scheme::Ml)?;
        let sender = key.policy().address();
        let mut ledger = Ledger::genesis([1; 32], &[(sender, 20_000_000)])?;
        ledger.accounts.get_mut(&sender).unwrap().policy = Some(key.policy());
        ledger.height = 4;
        let args = [BEGIN, &[limit, 1], &token.to_le_bytes()].concat();
        let tx = Transaction {
            chain: ledger.chain,
            sender,
            nonce: 0,
            policy_version: 0,
            expiry: 5,
            gas_limit: fee,
            max_fee_per_gas: 1,
            action: Action::Call {
                contract: hex::decode(SHA3)?.try_into().unwrap(),
                value: 0,
                args,
            },
        };
        let auth = key.sign(&tx.signing_input()?, TX_DOMAIN)?;
        Ok((ledger, Envelope { tx, auth }.encode()?))
    }

    #[test]
    fn bounds_prepaid_once_and_replay() -> Result<()> {
        for (limit, token, fee) in [
            (0, 0, 100000),
            (201, 1, 22210000),
            (1, VOCAB, 210000),
            (1, 0, 209999),
        ] {
            let (mut l, signed) = request(limit, token, fee)?;
            let before = l.root();
            assert!(l.open_ai(&signed, 5).is_err());
            assert_eq!(l.root(), before);
        }
        let (mut l, signed) = request(1, 42, 210000)?;
        assert!(l.open_ai(&signed, 6).is_err());
        assert_eq!(l.open_ai(&signed, 5)?.1, 210000);
        assert!(l.open_ai(&signed, 5).is_err());
        assert_eq!(l.fees(), 210000);
        Ok(())
    }

    #[test]
    fn payment_failure_rolls_back_job_and_mainnet_refuses_trial() -> Result<()> {
        let (mut l, raw) = request(1, 42, 210000)?;
        let before = l.root();
        let mut body = TAG.to_vec();
        body.extend(l.chain);
        body.extend(5u64.to_le_bytes());
        body.extend(before);
        body.push(0);
        body.extend((raw.len() as u32).to_le_bytes());
        body.extend(raw);
        body.extend(1u32.to_le_bytes());
        body.push(1);
        assert!(l
            .apply_transfer_batch(&body)
            .unwrap_err()
            .to_string()
            .contains("V1 payments"));
        assert_eq!(l.root(), before);
        assert_eq!(l.fees(), 0);
        l.chain = hex::decode(deposit::MAINNET)?.try_into().unwrap();
        assert_eq!(
            l.apply_transfer_batch(&body).unwrap_err().to_string(),
            "staging only"
        );
        Ok(())
    }

    #[test]
    fn partial_tail_and_disk_resume() -> Result<()> {
        let Ok(path) = std::env::var("ARQ_TRIAL_MODEL") else {
            return Ok(());
        };
        let bytes = std::fs::read(path)?;
        let (mut l, raw) = request((CHUNK + 1) as u8, 464, 100000 + 110000 * (CHUNK as u64 + 1))?;
        let (mut job, _) = l.open_ai(&raw, 5)?;
        let first = job.advance(&bytes)?;
        assert_eq!(first.len(), CHUNK * 36);
        let mut snapshot = vec![];
        job.write(&mut snapshot);
        let mut reloaded = Job::read(&mut Reader(&snapshot))?;
        assert_eq!(reloaded.root(l.root()), job.root(l.root()));
        assert_eq!(reloaded.advance(&bytes)?.len(), 36);
        assert!(reloaded.finished() && reloaded.kv.is_empty());
        let mut altered = bytes;
        altered[1000] ^= 1;
        assert!(job.advance(&altered).is_err());
        Ok(())
    }
}

// H2 staging only. The signed request and cumulative score digest give every
// seat the same draw, including after a snapshot restore. Logits use Q12 units.
fn choose(logits: &[i64], history: &[u32], seed: u64) -> u32 {
    let mut penalty = vec![0i64; logits.len()];
    for &id in history.iter().rev().take(48) {
        penalty[id as usize] = (penalty[id as usize] + 3000).min(12000);
    }
    if let Some(&id) = history.last() {
        penalty[id as usize] += 6000;
    }
    if history.len() >= 2 {
        let suffix = &history[history.len() - 2..];
        for triple in history.windows(3) {
            if &triple[..2] == suffix {
                penalty[triple[2] as usize] = i64::MAX;
            }
        }
    }
    // Stable ties by token ID. Take the best 32 eligible continuations.
    let mut ranked: Vec<_> = logits
        .iter()
        .enumerate()
        .filter(|(i, _)| penalty[*i] != i64::MAX && *i != 50256)
        .map(|(i, v)| (penalty[i] - v, i as u32))
        .collect();
    if ranked.len() > 32 {
        ranked.select_nth_unstable(32);
        ranked.truncate(32);
    }
    ranked.sort_unstable();
    // Integer exponential approximation: every 2048 units halve the weight.
    let weights: Vec<_> = ranked
        .iter()
        .map(|(v, _)| {
            let diff = (v - ranked[0].0) as u64;
            (4096 - diff % 2048) >> (diff / 2048).min(13)
        })
        .collect();
    let mut draw = seed % weights.iter().sum::<u64>();
    for ((_, id), weight) in ranked.into_iter().zip(weights) {
        if draw < weight {
            return id;
        }
        draw -= weight;
    }
    unreachable!()
}

#[cfg(test)]
mod sampling_tests {
    use super::*;
    #[test]
    fn blocks_repeated_triples_but_uses_the_signed_draw() {
        let scores = [0, 0, 1000000, 0, 0, 0];
        let history = [0, 1, 2, 0, 1];
        let pick = |n| choose(&scores, &history, n);
        assert_eq!(pick(22), pick(22));
        assert_ne!(pick(0), pick(4096));
        assert!((0..100).all(|n| pick(n) != 2));
    }
    #[cfg(feature = "ai-fast-trial")]
    #[test]
    fn both_schedules_roundtrip_without_changing_old_roots() {
        for varied in [false, true] {
            let job = Job {
                varied,
                request: [4; 32],
                limit: 1,
                prompt: vec![100],
                generated: vec![11],
                scores: [3; 32],
                kv: Arc::from([]),
                kv_hash: hash(&[&[]]),
            };
            let mut bytes = vec![];
            job.write(&mut bytes);
            assert_eq!(bytes[STATE.len() + 33], if varied { 129 } else { 1 });
            let mut input = Reader(&bytes);
            let restored = Job::read(&mut input).unwrap();
            input.finish().unwrap();
            assert_eq!(job.root([7; 32]), restored.root([7; 32]));
            assert_eq!(restored.varied, varied);
        }
    }
}

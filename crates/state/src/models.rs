//! Additional ARQ mainnet models. Archive, paid open, and ready continuation
//! use the existing Category 5 batch path. Slow inference never runs in apply.
use super::*;
use std::{
    io::{Read, Write},
    os::unix::net::UnixStream,
    time::Duration,
};

// A release must pin an agreed future block. Never take this from RPC or a peer.
const ARCHIVE_FIRST: u64 = 80_520;
fn archive_op(op: u8) -> bool {
    cfg!(feature = "model-archive") && op == 6
}
const STATE: &[u8] = b"ARQ_MODELS_STATE_V1";
const OPEN: &[u8] = b"ARQ_MODEL_OPEN_V1";
const WIDTH: usize = 1 << 20;
const STEP: usize = 20;
const RUNTIME: &str = "9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b";

pub(super) fn enabled(chain: Id, h: u64) -> bool {
    hex::encode(chain) == deposit::MAINNET
        && cfg!(feature = "model-archive") && h >= ARCHIVE_FIRST
}

struct Image {
    digest: &'static str,
    tree: &'static str,
    size: usize,
    vocab: u32,
}
const IMAGES: [Image; 2] = [
    Image {
        digest: "04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19",
        tree: "1623eb23427bc0b4aafc1d228b469a427c21e9e3e7da6ba9a849a118019a4021",
        size: 2489894016,
        vocab: 262208,
    },
    Image {
        digest: "88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a",
        tree: "04dd5187de24844c393636d9db553ab771462d86ddd6501191aed8cccb242e1f",
        size: 2491874272,
        vocab: 200064,
    },
];

impl Image {
    fn count(&self) -> usize {
        self.size.div_ceil(WIDTH)
    }
    fn verify(&self, index: usize, r: &mut Reader<'_>) -> Result<()> {
        ensure!(index < self.count(), "part out of bounds");
        let bytes = r.take(WIDTH.min(self.size - index * WIDTH))?;
        let mut node = hash(&[
            b"ARQ_MODEL_PART_V1",
            &hex::decode(self.digest)?,
            &(index as u32).to_le_bytes(),
            bytes,
        ]);
        let (mut at, mut width) = (index, self.count());
        while width > 1 {
            let other: Id = r.array()?;
            if at ^ 1 >= width {
                ensure!(other == node, "noncanonical last node");
            }
            let (a, b) = if at % 2 == 0 {
                (node, other)
            } else {
                (other, node)
            };
            node = hash(&[b"ARQ_MODEL_NODE_V1", &a, &b]);
            at /= 2;
            width = width.div_ceil(2);
        }
        ensure!(hex::encode(node) == self.tree, "bad model proof");
        Ok(())
    }
}

#[derive(Clone, Default)]
pub(super) struct State {
    pub(super) parts: [u16; 2],
    run: Option<Run>,
}
#[derive(Clone)]
struct Run {
    model: u8,
    request: Id,
    limit: u8,
    prompt: Vec<u32>,
    tokens: Vec<u32>,
}

fn ids(r: &mut Reader<'_>, vocab: u32, min: usize, max: usize) -> Result<Vec<u32>> {
    let n = r.byte()? as usize;
    ensure!((min..=max).contains(&n), "bad length");
    (0..n)
        .map(|_| {
            let id = u32::from_le_bytes(r.array()?);
            ensure!(id < vocab, "invalid token");
            Ok(id)
        })
        .collect()
}
fn write_ids(out: &mut Vec<u8>, ids: &[u32]) {
    out.push(ids.len() as u8);
    for id in ids {
        out.extend(id.to_le_bytes());
    }
}
impl State {
    pub(super) fn write(&self, out: &mut Vec<u8>) {
        out.extend(STATE);
        for n in self.parts {
            out.extend(n.to_le_bytes());
        }
        if let Some(run) = &self.run {
            out.extend([1, run.model, run.limit]);
            out.extend(run.request);
            write_ids(out, &run.prompt);
            write_ids(out, &run.tokens);
        } else {
            out.push(0);
        }
    }
    pub(super) fn read(r: &mut Reader<'_>) -> Result<Self> {
        ensure!(r.take(STATE.len())? == STATE, "bad model state");
        let parts = [
            u16::from_le_bytes(r.array()?),
            u16::from_le_bytes(r.array()?),
        ];
        ensure!(
            parts != [0, 0]
                && parts
                    .iter()
                    .zip(&IMAGES)
                    .all(|(&n, i)| n as usize <= i.count()),
            "invalid archive cursor"
        );
        let run = match r.byte()? {
            0 => None,
            1 if !cfg!(feature = "model-archive") => {
                let model = r.byte()?;
                let image = IMAGES.get(model as usize).context("bad model")?;
                ensure!(
                    parts[model as usize] as usize == image.count(),
                    "archive incomplete"
                );
                let limit = r.byte()?;
                ensure!((1..=120).contains(&limit), "invalid limit");
                let request = r.array()?;
                let prompt = ids(r, image.vocab, 1, 80)?;
                let tokens = ids(r, image.vocab, 0, limit as usize)?;
                ensure!(
                    tokens.len() == limit as usize || tokens.len() % STEP == 0,
                    "bad cursor"
                );
                Some(Run {
                    model,
                    request,
                    limit,
                    prompt,
                    tokens,
                })
            }
            _ => bail!("bad state flag"),
        };
        Ok(Self { parts, run })
    }
    pub(super) fn root(&self, base: Id) -> Id {
        let mut b = Vec::new();
        self.write(&mut b);
        hash(&[
            b"ARQ_MODELS_V1",
            &base,
            RUNTIME.as_bytes(),
            IMAGES[0].tree.as_bytes(),
            IMAGES[1].tree.as_bytes(),
            &b,
        ])
    }
    fn busy(&self) -> bool {
        self.run
            .as_ref()
            .is_some_and(|j| j.tokens.len() < j.limit as usize)
    }
}

impl Run {
    fn work(&self) -> Id {
        let mut b = vec![self.model, self.limit];
        b.extend(self.request);
        write_ids(&mut b, &self.prompt);
        write_ids(&mut b, &self.tokens);
        hash(&[
            b"ARQ_MODEL_WORK_V1",
            RUNTIME.as_bytes(),
            IMAGES[self.model as usize].digest.as_bytes(),
            &b,
        ])
    }
    fn accept(&mut self, key: Id, bytes: &[u8]) -> Result<()> {
        let n = STEP.min(self.limit as usize - self.tokens.len());
        ensure!(
            self.work() == key && n != 0 && bytes.len() == 4 * n,
            "bad prepared slice"
        );
        let ids: Vec<_> = bytes
            .chunks_exact(4)
            .map(|x| u32::from_le_bytes(x.try_into().unwrap()))
            .collect();
        ensure!(
            ids.iter().all(|&v| v < IMAGES[self.model as usize].vocab),
            "invalid output"
        );
        self.tokens.extend(ids);
        Ok(())
    }
    fn advance(&mut self, r: &mut Reader<'_>) -> Result<Vec<u8>> {
        let key: Id = r.array()?;
        ensure!(key == self.work(), "wrong input or cursor");
        let seat = ai::SEAT.get().context("missing seat")?;
        let mut stream = UnixStream::connect(format!("/run/arq-models/seat-{seat}"))?;
        stream.set_read_timeout(Some(Duration::from_millis(50)))?;
        stream.set_write_timeout(Some(Duration::from_millis(50)))?;
        stream.write_all(&key)?;
        stream.shutdown(std::net::Shutdown::Write)?;
        let mut answer = vec![];
        stream
            .take((32 + STEP * 4 + 1) as u64)
            .read_to_end(&mut answer)?;
        ensure!(answer.starts_with(&key), "missing local execution");
        self.accept(key, &answer[32..])?;
        Ok(answer[32..].to_vec())
    }
}

impl Ledger {
    fn start_model(&mut self, raw: &[u8], h: u64, model: u8) -> Result<(Run, u64)> {
        let image = &IMAGES[model as usize];
        let envelope = Envelope::decode(raw)?;
        let t = &envelope.tx;
        let Action::Call {
            contract,
            value: 0,
            args,
        } = &t.action
        else {
            bail!("expected model call")
        };
        ensure!(
            t.chain == self.chain && t.expiry >= h && hex::encode(contract) == image.digest,
            "wrong model domain"
        );
        ensure!(
            !uses_wrapped_gas(self.chain, h) && !t.sender.starts_with(arq_evm::live::PREFIX),
            "bad fee domain"
        );
        let mut r = Reader(args.strip_prefix(OPEN).context("wrong model call")?);
        let limit = r.byte()?;
        ensure!((1..=120).contains(&limit), "bad limit");
        let prompt = ids(&mut r, image.vocab, 1, 80)?;
        r.finish()?;
        let a = self.accounts.get_mut(&t.sender).context("unknown payer")?;
        ensure!(
            a.nonce == t.nonce && a.version == t.policy_version,
            "bad nonce or policy"
        );
        let fee = 100_000 + 80_000 * prompt.len() as u64 + 110_000 * u64::from(limit);
        ensure!(
            t.max_fee_per_gas == 1 && t.gas_limit == fee && a.balance >= fee.into(),
            "bad fee"
        );
        verify(
            a.policy.as_ref().context("unregistered")?,
            &t.signing_input()?,
            TX_DOMAIN,
            &envelope.auth,
        )?;
        a.nonce = a.nonce.checked_add(1).context("nonce exhausted")?;
        a.balance -= u128::from(fee);
        self.fees = self.fees.checked_add(fee.into()).context("fee overflow")?;
        Ok((
            Run {
                model,
                request: hash(&[raw]),
                limit,
                prompt,
                tokens: vec![],
            },
            fee,
        ))
    }

    pub(super) fn apply_model(
        &mut self,
        body: &[u8],
        height: u64,
        op: u8,
        mut r: Reader<'_>,
    ) -> Result<Receipt> {
        ensure!(
            archive_op(op) && enabled(self.chain, height) && self.ai.as_ref().is_some_and(|q| q.ready() && q.tuned()),
            "model execution unavailable"
        );
        let model = r.byte()?;
        let i = model as usize;
        let image = IMAGES.get(i).context("bad model")?;
        let mut next = self.clone();
        let mut state = next.models.take().unwrap_or_default();
        let mut output = vec![];
        let mut gas = 0;
        ensure!(
            body.len() <= if op == 6 { WIDTH + 61_000 } else { 60_000 },
            "body too large"
        );
        match op {
            6 => {
                let index = u16::from_le_bytes(r.array()?);
                ensure!(index == state.parts[i], "wrong archive order");
                image.verify(index as usize, &mut r)?;
                state.parts[i] += 1;
            }
            7 => {
                ensure!(
                    !state.busy() && state.parts[i] as usize == image.count(),
                    "busy or incomplete"
                );
                let (job, fee) = next.start_model(&r.blob(48000)?, height, model)?;
                gas = fee;
                state.run = Some(job);
            }
            8 => {
                ensure!(state.busy(), "no active run");
                let job = state.run.as_mut().context("no job")?;
                ensure!(job.model == model, "wrong model");
                output = job.advance(&mut r)?;
            }
            _ => bail!("bad model operation"),
        }
        let payments = r.blob(60000)?;
        r.finish()?;
        ensure!(payments.starts_with(batch::TAG), "expected native payments");
        gas = next
            .apply_transfer_batch(&payments)?
            .gas
            .checked_add(gas)
            .context("gas overflow")?;
        ensure!(next.height == height, "payment height");
        next.models = Some(state);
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
}

impl Ledger {
    /// Only verified checkpoint data reaches a worker. The descriptor is
    /// independent of payment heights so an idle or payment block cannot
    /// invalidate an in-flight computation.
    pub fn model_work(&self) -> Option<String> {
        let state = self.models.as_ref()?;
        let run = state.run.as_ref()?;
        if !state.busy() {
            return None;
        }
        let mut input = vec![run.model, run.limit];
        input.extend(run.request);
        write_ids(&mut input, &run.prompt);
        write_ids(&mut input, &run.tokens);
        Some(format!(
            "{} {}",
            hex::encode(run.work()),
            hex::encode(input)
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn run() -> Run {
        Run {
            model: 0,
            request: [2; 32],
            limit: 25,
            prompt: vec![2, 3],
            tokens: vec![],
        }
    }
    #[test]
    fn last_part_and_forged_paths() -> Result<()> {
        let model = hex::encode([42u8; 32]);
        let leaf = hash(&[
            b"ARQ_MODEL_PART_V1",
            &[42; 32],
            &2u32.to_le_bytes(),
            b"last",
        ]);
        let left = [9; 32];
        let top = hex::encode(hash(&[
            b"ARQ_MODEL_NODE_V1",
            &left,
            &hash(&[b"ARQ_MODEL_NODE_V1", &leaf, &leaf]),
        ]));
        // A small synthetic tail with a duplicate right edge.
        let img = Image {
            size: WIDTH * 2 + 4,
            vocab: 20,
            digest: Box::leak(model.into_boxed_str()),
            tree: Box::leak(top.into_boxed_str()),
        };
        let mut body = [b"last".as_slice(), &leaf, &left].concat();
        let mut r = Reader(&body);
        img.verify(2, &mut r)?;
        r.finish()?;
        for index in [0, 1, 3] {
            assert!(img.verify(index, &mut Reader(&body)).is_err());
        }
        for pos in [0, 4, 36] {
            body[pos] ^= 1;
            assert!(img.verify(2, &mut Reader(&body)).is_err());
            body[pos] ^= 1;
        }
        Ok(())
    }
    #[test]
    #[cfg(feature = "model-archive")]
    fn archive_only_boundary_and_snapshot() -> Result<()> {
        let chain: Id = hex::decode(deposit::MAINNET)?.try_into().unwrap();
        assert!(!enabled(chain, ARCHIVE_FIRST - 1));
        assert!(enabled(chain, ARCHIVE_FIRST));
        assert!(!enabled([1; 32], ARCHIVE_FIRST));
        for op in 0..=255 { assert_eq!(archive_op(op), op == 6); }
        let mut state = State { parts: [2375, 2377], run: None };
        let mut bytes = Vec::new();
        state.write(&mut bytes);
        let mut r = Reader(&bytes);
        assert_eq!(state.root(chain), State::read(&mut r)?.root(chain));
        r.finish()?;
        state.run = Some(run());
        bytes.clear();
        state.write(&mut bytes);
        assert!(State::read(&mut Reader(&bytes)).is_err());
        Ok(())
    }
    #[test]
    #[cfg(not(feature = "model-archive"))]
    fn progress_and_recovery() -> Result<()> {
        let mut task = run();
        let key = task.work();
        let mut other = run();
        other.model = 1;
        assert_ne!(other.work(), key);
        other = run();
        other.request[0] ^= 1;
        assert_ne!(other.work(), key);
        assert!(task.accept(key, &[255; 80]).is_err());
        assert!(task.accept(key, &[0; 76]).is_err());
        assert_eq!(task.work(), key);
        task.accept(key, &[0; 80])?;
        assert!(task.accept(key, &[0; 20]).is_err());
        let state = State {
            parts: [IMAGES[0].count() as u16, 0],
            run: Some(task),
        };
        let mut bytes = vec![];
        state.write(&mut bytes);
        let mut r = Reader(&bytes);
        let mut restored = State::read(&mut r)?;
        r.finish()?;
        assert_eq!(state.root([7; 32]), restored.root([7; 32]));
        let cursor = restored.run.as_mut().unwrap();
        cursor.accept(cursor.work(), &[0; 20])?;
        assert!(!restored.busy());
        assert_ne!(state.root([7; 32]), restored.root([7; 32]));
        bytes[STATE.len()] = 0;
        assert!(State::read(&mut Reader(&bytes)).is_err());
        Ok(())
    }
    #[test]
    fn historical_snapshots_have_no_new_commitment() {
        let mut ledger = Ledger::genesis([1; 32], &[([2; 32], 1_000_000_000)]).unwrap();
        ledger.ai = Some(ai::Job::Upgrade(11));
        let before = ledger.root();
        assert!(ledger.model_work().is_none());
        assert!(ledger.apply_model(&[], 5, 6, Reader(&[])).is_err());
        assert_eq!(ledger.root(), before);
        ledger.models = Some(State {
            parts: [IMAGES[0].count() as u16, 0],
            run: Some(run()),
        });
        assert_ne!(before, ledger.root());
        let key = ledger.model_work().unwrap();
        ledger.height += 1;
        assert_eq!(key, ledger.model_work().unwrap());
    }
}

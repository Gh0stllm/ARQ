//! Resumable Qwen3 ledger. The certified archive is the source of the model.
//! Prompt and output IDs are canonical. KV caches can be discarded at any point.
use super::*;
#[cfg(not(feature = "qwen-portable-trial"))]
use std::process::Command;
use std::sync::OnceLock;

#[cfg(feature = "qwen-portable-trial")]
pub const TAG: &[u8] = b"ARQ_QWEN_STEP_2";
#[cfg(not(feature = "qwen-portable-trial"))]
pub const TAG: &[u8] = b"ARQ_QWEN_STEP_1";
pub(crate) const STATE: &[u8] = b"ARQ_QWEN_STATE_1";
const BEGIN: &[u8] = b"ARQ_QWEN_OPEN_1";
const MODEL: &str = "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897";
#[cfg(feature = "qwen-portable-trial")]
const RUNTIME: &str = "ARQ_PORTABLE_20_V1";
#[cfg(not(feature = "qwen-portable-trial"))]
const RUNTIME: &str = "9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b";
const MANIFEST: &str = include_str!("qwen_chunks.txt");
#[cfg(feature = "qwen-portable-trial")]
const KERNEL: &str = concat!(
    include_str!("portable/kernel.rs"),
    include_str!("portable/layout.rs")
);
#[cfg(not(feature = "qwen-portable-trial"))]
const KERNEL: &str = include_str!("qwen_decode.py");
// Version 2 reuses 23 signed base chunks. Only full chunks 22..=32 change.
// Wire indices 34..=44 strictly append to the original archive.
const TUNED: &str = "b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea";
const TUNED_MANIFEST: &str = include_str!("qwen_tuned_chunks.txt");
const FIRST: usize = 22;
const CHANGED: usize = 11;
const WIDTH: usize = 32 * 1024 * 1024;
const SIZE: usize = 1_107_409_472;
const PARTS: usize = SIZE.div_ceil(WIDTH);
const VOCAB: u32 = 151936;
const OUTPUT: u8 = 240;
const STEP: usize = if cfg!(feature = "qwen-portable-trial") {
    20
} else {
    64
};
pub(super) static SEAT: OnceLock<usize> = OnceLock::new();

pub fn set_seat(me: usize) -> Result<()> {
    ensure!(me < 4 && SEAT.set(me).is_ok(), "bad Qwen seat");
    Ok(())
}

// The optional mixed-profile binary can validate historical ARQ snapshots.
// Selection still requires the producer's separate, explicit enablement.
pub(crate) fn enabled(chain: Id, height: u64) -> bool {
    if hex::encode(chain) == deposit::MAINNET {
        cfg!(feature = "qwen-execution-v2") && height >= 62060
    } else {
        height >= 5
    }
}

fn check_part(index: usize, bytes: &[u8]) -> Result<()> {
    ensure!(
        index < PARTS && bytes.len() == WIDTH.min(SIZE - index * WIDTH),
        "wrong chunk length"
    );
    ensure!(
        MANIFEST.lines().nth(index) == Some(hex::encode(hash(&[bytes])).as_str()),
        "wrong model chunk"
    );
    Ok(())
}
fn read_ids(r: &mut Reader<'_>, max: u8) -> Result<Vec<u32>> {
    let n = r.byte()?;
    ensure!((1..=max).contains(&n), "bad length");
    (0..n)
        .map(|_| {
            let id = u32::from_le_bytes(r.array()?);
            ensure!(id < VOCAB, "invalid token");
            Ok(id)
        })
        .collect()
}
#[derive(Clone)]
pub(super) enum Job {
    Archive(u8),
    Upgrade(u8),
    Run {
        tuned: bool,
        request: Id,
        limit: u8,
        prompt: Vec<u32>,
        generated: Vec<u32>,
    },
}
impl Job {
    pub(super) fn tuned(&self) -> bool {
        matches!(self, Self::Upgrade(_) | Self::Run { tuned: true, .. })
    }
    fn version(&self) -> (&'static str, &'static str) {
        if self.tuned() {
            (TUNED, TUNED_MANIFEST)
        } else {
            (MODEL, MANIFEST)
        }
    }
    fn next_update(&self, index: usize) -> Result<usize> {
        let count = match self {
            Self::Upgrade(n) => *n as usize,
            previous if previous.ready() && !previous.tuned() => 0,
            _ => bail!("incomplete base, active run or already upgraded"),
        };
        ensure!(
            count < CHANGED && index == PARTS + count,
            "wrong upgrade order"
        );
        Ok(count)
    }
    fn parts(&self) -> usize {
        match self {
            Self::Archive(n) => *n as usize,
            Self::Upgrade(_) | Self::Run { .. } => PARTS,
        }
    }
    pub(super) fn ready(&self) -> bool {
        match self {
            Self::Upgrade(n) => *n as usize == CHANGED,
            Self::Archive(_) => self.parts() == PARTS,
            Self::Run {
                limit, generated, ..
            } => generated.len() == *limit as usize,
        }
    }
    pub(super) fn write(&self, b: &mut Vec<u8>) {
        b.extend(STATE);
        match self {
            Self::Archive(n) => b.extend([0, *n]),
            Self::Upgrade(n) => b.extend([2, *n]),
            Self::Run {
                tuned,
                request,
                limit,
                prompt,
                generated,
            } => {
                b.push(if *tuned { 3 } else { 1 });
                b.extend(request);
                b.push(*limit);
                for ids in [prompt, generated] {
                    b.push(ids.len() as u8);
                    for id in ids {
                        b.extend(id.to_le_bytes());
                    }
                }
            }
        }
    }
    pub(super) fn root(&self, base: Id) -> Id {
        let mut state = vec![];
        self.write(&mut state);
        let (model, manifest) = self.version();
        hash(&[
            b"ARQ_QWEN_EXECUTION_V1",
            &base,
            model.as_bytes(),
            RUNTIME.as_bytes(),
            &hash(&[manifest.as_bytes(), KERNEL.as_bytes()]),
            &state,
        ])
    }
    pub(super) fn read(r: &mut Reader<'_>) -> Result<Self> {
        ensure!(r.take(STATE.len())? == STATE, "bad Qwen state");
        Ok(match r.byte()? {
            0 => {
                let n = r.byte()?;
                ensure!((1..=PARTS as u8).contains(&n), "invalid chunk count");
                Self::Archive(n)
            }
            2 if cfg!(feature = "qwen-portable-trial") => {
                let parts = r.byte()?;
                ensure!((1..=CHANGED as u8).contains(&parts), "bad upgrade count");
                Self::Upgrade(parts)
            }
            kind @ (1 | 3) => {
                ensure!(
                    kind == 1 || cfg!(feature = "qwen-portable-trial"),
                    "unsupported tuned run"
                );
                let request = r.array()?;
                let limit = r.byte()?;
                ensure!((1..=OUTPUT).contains(&limit), "bad output limit");
                Self::Run {
                    tuned: kind == 3,
                    request,
                    limit,
                    prompt: read_ids(r, 80)?,
                    generated: read_ids(r, limit)?,
                }
            }
            _ => bail!("bad Qwen state kind"),
        })
    }
    fn advance(&mut self, n: usize) -> Result<Vec<u8>> {
        let Self::Run {
            tuned,
            prompt,
            generated,
            limit,
            ..
        } = self
        else {
            bail!("no job")
        };
        ensure!(
            (1..=STEP).contains(&n) && generated.len() + n <= *limit as usize,
            "invalid slice"
        );
        let seat = SEAT.get().context("missing Qwen seat")?;
        #[cfg(feature = "qwen-portable-trial")]
        let output = {
            use std::{
                io::{Read, Write},
                os::unix::net::UnixStream,
                time::Duration,
            };
            let path = std::path::PathBuf::from(
                std::env::var_os("ARQ_KERNEL_DIR")
                    .or_else(|| cfg!(feature = "qwen-execution-v2").then(|| "/run/arq-q20".into()))
                    .context("missing Qwen runtime")?,
            );
            let socket = if *tuned {
                format!("tuned-{seat}")
            } else {
                format!("seat-{seat}")
            };
            let mut stream = UnixStream::connect(path.join(socket))?;
            stream.set_read_timeout(Some(Duration::from_secs(90)))?;
            stream.set_write_timeout(Some(Duration::from_secs(1)))?;
            let mut frame = vec![n as u8];
            for token in prompt.iter().chain(generated.iter()) {
                frame.extend(token.to_le_bytes());
            }
            stream.write_all(&frame)?;
            stream.shutdown(std::net::Shutdown::Write)?;
            let mut bytes = Vec::new();
            stream.take((n * 4 + 1) as u64).read_to_end(&mut bytes)?;
            ensure!(bytes.len() == n * 4, "kernel unavailable");
            bytes
        };
        #[cfg(not(feature = "qwen-portable-trial"))]
        let output = {
            let result = Command::new("/usr/bin/python3")
                .args(["-I", "-B", "-c", KERNEL])
                .arg(seat.to_string())
                .arg(n.to_string())
                .args(prompt.iter().chain(generated.iter()).map(u32::to_string))
                .output()?;
            ensure!(
                result.status.success() && result.stdout.len() == n * 4,
                "kernel failed"
            );
            result.stdout
        };
        for buf in output.chunks_exact(4) {
            let id = u32::from_le_bytes(buf.try_into()?);
            ensure!(id < VOCAB, "invalid prediction");
            generated.push(id);
        }
        Ok(output)
    }
}
impl Ledger {
    fn open_qwen(&mut self, raw: &[u8], height: u64) -> Result<(Job, u64)> {
        ensure!(
            self.ai.as_ref().is_some_and(Job::ready),
            "archive incomplete or job active"
        );
        let tuned = self.ai.as_ref().is_some_and(Job::tuned);
        let model = if tuned { TUNED } else { MODEL };
        let e = Envelope::decode(raw)?;
        let t = &e.tx;
        let Action::Call {
            contract,
            value: 0,
            args,
        } = &t.action
        else {
            bail!("expected zero-value Qwen call")
        };
        ensure!(
            t.chain == self.chain && t.expiry >= height && hex::encode(contract) == model,
            "wrong domain"
        );
        if hex::encode(self.chain) == deposit::MAINNET {
            ensure!(
                !uses_wrapped_gas(self.chain, height),
                "unsupported sponsor policy"
            );
            #[cfg(feature = "evm-mainnet")]
            ensure!(
                !t.sender.starts_with(arq_evm::live::PREFIX),
                "reserved EVM prefix"
            );
        }
        let mut r = Reader(args.strip_prefix(BEGIN).context("bad command")?);
        let limit = r.byte()?;
        let max = if hex::encode(self.chain) == deposit::MAINNET {
            120
        } else {
            OUTPUT
        };
        ensure!((1..=max).contains(&limit), "invalid token budget");
        let prompt = read_ids(&mut r, 80)?;
        r.finish()?;
        let a = self.accounts.get_mut(&t.sender).context("unknown sender")?;
        ensure!(
            t.nonce == a.nonce && t.policy_version == a.version,
            "bad nonce or version"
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
            &e.auth,
        )?;
        a.nonce = a.nonce.checked_add(1).context("nonce exhausted")?;
        a.balance -= u128::from(fee);
        self.fees = self.fees.checked_add(fee.into()).context("fee overflow")?;
        Ok((
            Job::Run {
                tuned,
                request: hash(&[raw]),
                limit,
                prompt,
                generated: vec![],
            },
            fee,
        ))
    }
    pub(super) fn apply_ai(&mut self, body: &[u8]) -> Result<Receipt> {
        ensure!(
            enabled(
                self.chain,
                self.height.checked_add(1).context("height overflow")?
            ) && body.len() <= batch::MAX_BYTES,
            "staging only or execution disabled"
        );
        let height = self.height.checked_add(1).context("height overflow")?;
        let mut r = Reader(body.strip_prefix(TAG).context("bad tag")?);
        ensure!(
            r.array::<32>()? == self.chain && r.u64()? == height && r.array::<32>()? == self.root(),
            "wrong chain, height or parent"
        );
        let op = r.byte()?;
        #[cfg(feature = "model-execution")]
        if matches!(op, 6..=8) {
            return self.apply_model(body, height, op, r);
        }
        let mut next = self.clone();
        ensure!(op == 2 || body.len() <= 60000, "oversized step");
        let (mut job, mut gas) = match op {
            0 => next.open_qwen(&r.blob(48000)?, height)?,
            1 | 5 => {
                let j = next.ai.take().context("no job")?;
                ensure!(j.tuned() == (op == 5), "wrong continuation version");
                let Job::Run {
                    request, generated, ..
                } = &j
                else {
                    bail!("no run")
                };
                ensure!(
                    r.array::<32>()? == *request && r.byte()? as usize == generated.len(),
                    "stale continuation"
                );
                (j, 0)
            }
            2 => {
                let index = r.byte()? as usize;
                if index < PARTS {
                    let i = next.ai.as_ref().map_or(0, Job::parts);
                    ensure!(index == i, "wrong chunk index");
                    check_part(i, r.take(WIDTH.min(SIZE - i * WIDTH))?)?;
                    (Job::Archive((i + 1) as u8), 0)
                } else {
                    ensure!(
                        cfg!(feature = "qwen-portable-trial")
                            && (hex::encode(self.chain) != deposit::MAINNET || height >= 63044),
                        "upgrade disabled"
                    );
                    let count = next
                        .ai
                        .as_ref()
                        .context("missing base")?
                        .next_update(index)?;
                    let data = r.take(WIDTH)?;
                    ensure!(
                        TUNED_MANIFEST.lines().nth(FIRST + count)
                            == Some(hex::encode(hash(&[data])).as_str()),
                        "wrong replacement chunk"
                    );
                    (Job::Upgrade((count + 1) as u8), 0)
                }
            }
            _ => bail!("invalid operation"),
        };
        let n = if op == 2 { 0 } else { r.byte()? as usize };
        let payments = r.blob(60000)?;
        r.finish()?;
        ensure!(payments.starts_with(batch::TAG), "expected V1 payments");
        gas = gas
            .checked_add(next.apply_transfer_batch(&payments)?.gas)
            .context("gas overflow")?;
        ensure!(next.height == height, "invalid payment height");
        let output = if op == 2 { vec![] } else { job.advance(n)? };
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
        let view = self.qwen_view();
        #[cfg(feature = "model-archive")]
        {
            let [gemma, phi] = self.models.as_ref().map_or([0, 0], |m| m.parts);
            return format!("{view} gemma_parts={gemma} phi_parts={phi}");
        }
        #[cfg(not(feature = "model-archive"))]
        view
    }
    fn qwen_view(&self) -> String {
        match &self.ai {
            None => "parts=0".to_owned(),
            Some(Job::Archive(n)) => format!("parts={n}"),
            Some(Job::Upgrade(n)) => format!("parts={PARTS} updated={n} active=false"),
            Some(
                j @ Job::Run {
                    tuned,
                    request,
                    limit,
                    prompt,
                    generated,
                },
            ) => {
                let ids = |v: &[u32]| v.iter().map(u32::to_string).collect::<Vec<_>>().join(",");
                format!(
                    "parts={PARTS} active={} request={} limit={limit} prompt={} tokens={} updated={}",
                    !j.ready(),
                    hex::encode(request),
                    ids(prompt),
                    ids(generated),
                    if *tuned { CHANGED } else { 0 }
                )
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ledger() -> Ledger {
        let mut l = Ledger::genesis([9; 32], &[([7; 32], 1_000_000_000)]).unwrap();
        l.height = 4;
        l
    }
    fn body(l: &Ledger, payload: &[u8]) -> Vec<u8> {
        [
            TAG,
            &l.chain,
            &(l.height + 1).to_le_bytes(),
            &l.root(),
            payload,
        ]
        .concat()
    }
    #[test]
    fn malformed_or_out_of_order_chunks_are_atomic() {
        assert_eq!(MANIFEST.lines().count(), PARTS);
        let mut l = ledger();
        let start = l.root();
        for payload in [&[2u8, 1][..], &[2, 0, 0], &[0, 0, 0, 0, 0], &[1], &[3]] {
            assert!(l.apply_ai(&body(&l, payload)).is_err());
            assert_eq!(l.root(), start);
        }
        assert!(check_part(PARTS - 1, &vec![0; SIZE % WIDTH]).is_err());
        assert!(check_part(PARTS, &[]).is_err());
        l.chain = hex::decode(deposit::MAINNET).unwrap().try_into().unwrap();
        assert!(
            l.apply_ai(&body(&l, &[1]))
                .unwrap_err()
                .to_string()
                .contains("staging only")
        );
    }
    #[test]
    #[cfg(feature = "qwen-portable-trial")]
    fn upgrade_boundaries() {
        assert_eq!(MANIFEST.lines().count(), PARTS);
        assert_eq!(TUNED_MANIFEST.lines().count(), PARTS);
        for (i, (a, b)) in MANIFEST.lines().zip(TUNED_MANIFEST.lines()).enumerate() {
            assert_eq!(a != b, (FIRST..FIRST + CHANGED).contains(&i));
        }
        let mut j = Job::Run {
            tuned: false,
            request: [3; 32],
            limit: 2,
            prompt: vec![25],
            generated: vec![45],
        };
        assert!(j.next_update(PARTS).is_err());
        if let Job::Run { generated, .. } = &mut j {
            generated.push(7);
        }
        assert_eq!(j.next_update(PARTS).unwrap(), 0);
        assert!(j.next_update(PARTS + 1).is_err());
        let old = j.root([5; 32]);
        if let Job::Run { tuned, .. } = &mut j {
            *tuned = true;
        }
        assert_ne!(old, j.root([5; 32]));
        assert!(j.next_update(PARTS).is_err());
        for n in 1..=CHANGED {
            let state = Job::Upgrade(n as u8);
            assert_eq!(state.ready(), n == CHANGED);
            assert!(state.next_update(PARTS + n - 1).is_err());
            assert_eq!(state.next_update(PARTS + n).is_ok(), n < CHANGED);
            let mut raw = vec![];
            state.write(&mut raw);
            assert_eq!(
                Job::read(&mut Reader(&raw)).unwrap().root([0; 32]),
                state.root([0; 32])
            );
        }
    }
    #[test]
    fn checkpoint_and_bounds() {
        let mut j = Job::Run {
            tuned: false,
            request: [3; 32],
            limit: 6,
            prompt: vec![785, 1156],
            generated: vec![220, 17],
        };
        let mut bytes = vec![];
        j.write(&mut bytes);
        let mut reader = Reader(&bytes);
        let k = Job::read(&mut reader).unwrap();
        reader.finish().unwrap();
        assert_eq!(k.root([0; 32]), j.root([0; 32]));
        assert!(!k.ready());
        assert!(j.advance(0).is_err());
        #[cfg(feature = "qwen-portable-trial")]
        assert_eq!(STEP, 20);
        assert!(j.advance(5).is_err());
        assert!(Job::read(&mut Reader(&bytes[..bytes.len() - 1])).is_err());
        let n = bytes.len();
        bytes[n - 4..].copy_from_slice(&VOCAB.to_le_bytes());
        assert!(Job::read(&mut Reader(&bytes)).is_err());
        assert!(!Job::Archive((PARTS - 1) as u8).ready());
        assert!(Job::Archive(PARTS as u8).ready());
    }
}

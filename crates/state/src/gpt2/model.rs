//! Quantized GPT-2 Small inference. Every division of signed values truncates
//! towards zero. No platform math library, sampling, external service or clock.
use super::*;
const W: usize = 768;
const VOCAB: usize = 50257;
const Q: i64 = 4096;
const SCALE: i64 = 1 << 24;
const SIZE: usize = 127716426;
const OUTPUT_TAG: &[u8] = b"ARQ_GPT2_OUTPUT_V1";
fn word(b: &[u8]) -> i64 {
    i32::from_be_bytes(b[..4].try_into().unwrap()) as i64
}
fn scale(b: &[u8]) -> i64 {
    u32::from_be_bytes(b[..4].try_into().unwrap()) as i64
}

pub(super) struct Net<'a> {
    t: Vec<&'a [u8]>,
    // One key and value vector per layer per position, private to this request.
    pub(super) kv: [Vec<Vec<i64>>; 12],
}
impl<'a> Net<'a> {
    pub(super) fn parse(mut b: &'a [u8]) -> Result<Self> {
        ensure!(
            b.len() == SIZE && hex::encode(hash(&[b])) == SHA3,
            "missing or corrupted GPT-2 state"
        );
        let mut sizes = vec![VOCAB * (W + 4), 1024 * W * 4, 2 * W * 4];
        for _ in 0..12 {
            sizes.extend([
                W * 8,
                W * 8,
                3 * W * (W + 8),
                W * (W + 8),
                4 * W * (W + 8),
                W * (4 * W + 8),
            ]);
        }
        sizes.extend([4097 * 4, 2049 * 2]);
        let mut t = Vec::new();
        for n in sizes {
            let (v, rest) = b.split_at(n);
            t.push(v);
            b = rest;
        }
        ensure!(b.is_empty(), "bad GPT-2 layout");
        Ok(Self {
            t,
            kv: Default::default(),
        })
    }
    fn norm(&self, x: &[i64], n: usize) -> Vec<i64> {
        let m = x.iter().sum::<i64>() / W as i64;
        let var = x.iter().map(|v| i128::from(v - m).pow(2)).sum::<i128>() / W as i128;
        let den = (var + 168).isqrt() as i64;
        let (g, b) = self.t[n].split_at(W * 4);
        x.iter()
            .enumerate()
            .map(|(i, v)| ((v - m) * Q / den) * word(&g[i * 4..]) / Q + word(&b[i * 4..]))
            .collect()
    }
    pub(super) fn linear(&self, x: &[i64], n: usize) -> Vec<i64> {
        #[cfg(all(target_arch="x86_64",target_feature="avx2",feature="ai-fast-trial"))]
        let packed = crate::ai_dot::Packed::new(x);
        let offset = if n == 0 { 4 } else { 8 };
        self.t[n]
            .chunks_exact(x.len() + offset)
            .map(|row| {
                let bias = if n == 0 { 0 } else { word(row) };
                #[cfg(all(target_arch="x86_64",target_feature="avx2",feature="ai-fast-trial"))]
                let dot = packed.dot(&row[offset..]);
                #[cfg(not(all(target_arch="x86_64",target_feature="avx2",feature="ai-fast-trial")))]
                let dot = row[offset..]
                    .iter()
                    .zip(x)
                    .map(|(&b, &a)| (b as i8 as i64) * a)
                    .sum::<i64>();
                (i128::from(dot) * i128::from(scale(&row[offset - 4..])) / SCALE as i128) as i64
                    + bias
            })
            .collect()
    }
    fn gelu(&self, a: i64) -> i64 {
        let x = i128::from(a);
        let cube = (x * x / 4096) * x / 4096;
        let z = ((x + cube * 183 / 4096) * 3268 / 4096) as i64;
        let index = (z.unsigned_abs() / 16) as usize;
        let t = if index >= 2048 {
            Q
        } else {
            u16::from_be_bytes(self.t[76][2 * index..2 * index + 2].try_into().unwrap()) as i64
        };
        a * (Q + t * z.signum()) / (2 * Q)
    }
    fn attention(&mut self, layer: usize, qkv: Vec<i64>) -> Vec<i64> {
        let mut y = vec![0; W];
        let kv = &mut self.kv[layer];
        kv.push(qkv);
        for h in (0..W).step_by(64) {
            let q = &kv.last().unwrap()[h..h + 64];
            let mut scores: Vec<i64> = kv
                .iter()
                .map(|v| {
                    q.iter()
                        .zip(&v[W + h..W + h + 64])
                        .map(|(a, b)| a * b)
                        .sum::<i64>()
                        / (8 * Q)
                })
                .collect();
            let max = *scores.iter().max().unwrap();
            for s in &mut scores {
                let d = (max - *s) as usize;
                *s = if d > 65536 {
                    0
                } else {
                    scale(&self.t[75][4 * (d / 16)..])
                };
            }
            let sum = scores.iter().sum::<i64>();
            for i in h..h + 64 {
                y[i] = scores
                    .iter()
                    .zip(kv.iter())
                    .map(|(s, v)| s * v[2 * W + i])
                    .sum::<i64>()
                    / sum;
            }
        }
        y
    }
    pub(super) fn step(&mut self, token: usize, pos: usize) -> Vec<i64> {
        let row = &self.t[0][(W + 4) * token..];
        let mut x: Vec<i64> = (0..W)
            .map(|i| {
                (row[4 + i] as i8 as i64) * scale(row) / Q + word(&self.t[1][4 * (W * pos + i)..])
            })
            .collect();
        for layer in 0..12 {
            let n = 3 + 6 * layer;
            let qkv = self.linear(&self.norm(&x, n), n + 2);
            let attn = self.attention(layer, qkv);
            for (v, r) in x.iter_mut().zip(self.linear(&attn, n + 3)) {
                *v += r;
            }
            let mut fc = self.linear(&self.norm(&x, n + 1), n + 4);
            for v in &mut fc {
                *v = self.gelu(*v);
            }
            for (v, r) in x.iter_mut().zip(self.linear(&fc, n + 5)) {
                *v += r;
            }
        }
        self.norm(&x, 2)
    }
}

pub(super) fn run(path: &std::path::Path, prompt: &[u32], count: usize) -> Result<Vec<u8>> {
    ensure!(
        !prompt.is_empty()
            && count > 0
            && prompt.len() + count <= 10
            && prompt.iter().all(|t| (*t as usize) < VOCAB),
        "invalid GPT-2 request"
    );
    use std::io::Read;
    let mut b = Vec::with_capacity(SIZE + 1);
    std::fs::File::open(path)?
        .take((SIZE + 1) as u64)
        .read_to_end(&mut b)?;
    let mut net = Net::parse(&b)?;
    let mut out = OUTPUT_TAG.to_vec();
    let mut next = 0;
    for pos in 0..prompt.len() + count - 1 {
        let token = prompt.get(pos).copied().unwrap_or(next);
        let hidden = net.step(token as usize, pos);
        if pos + 1 < prompt.len() {
            continue;
        }
        let logits = net.linear(&hidden, 0);
        let mut row = Vec::with_capacity(VOCAB * 4);
        next = 0;
        for (i, &v) in logits.iter().enumerate() {
            if v > logits[next as usize] {
                next = i as u32;
            }
            row.extend(i32::try_from(v)?.to_be_bytes());
        }
        out.extend(next.to_le_bytes());
        out.extend(hash(&[&row]));
    }
    Ok(out)
}

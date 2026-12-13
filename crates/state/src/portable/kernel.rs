//! Single-model CPU experiment. Read only an operator-verified GGUF.
//! No network, signing, chain writes or dependencies. Arithmetic order is fixed.
use std::{collections::HashMap, time::Instant};
include!("layout.rs");
#[repr(C)]
struct Weights {
    q: [u8; 256],
    scale: [i16; 16],
    min: [i16; 16],
    d: f32,
    m: f32,
}
struct Input {
    q: [i8; 256],
    sum: [i16; 16],
    d: f32,
}
fn half(b: &[u8]) -> f32 {
    let n = u16::from_le_bytes([b[0], b[1]]);
    let e = (n >> 10) & 31;
    assert!(e != 31);
    let f = (n & 1023) as u32;
    let mag = if e == 0 {
        f as f32 / 16777216.0
    } else {
        f32::from_bits(((e as u32 + 112) << 23) | (f << 13))
    };
    if n >> 15 == 0 {
        mag
    } else {
        -mag
    }
}
impl Weights {
    fn new(b: &[u8]) -> Self {
        let mut w = Self {
            q: [0; 256],
            scale: [0; 16],
            min: [0; 16],
            d: 0.,
            m: 0.,
        };
        if b.len() == 144 {
            w.d = half(b);
            w.m = half(&b[2..]);
            let s = &b[4..16];
            for i in 0..8 {
                let (sc, m) = if i < 4 {
                    (s[i] & 63, s[i + 4] & 63)
                } else {
                    (
                        (s[i + 4] & 15) | ((s[i - 4] >> 6) << 4),
                        (s[i + 4] >> 4) | ((s[i] >> 6) << 4),
                    )
                };
                for j in 2 * i..2 * i + 2 {
                    w.scale[j] = sc.into();
                    w.min[j] = m.into();
                }
                for j in 0..32 {
                    w.q[32 * i + j] = (b[16 + 32 * (i / 2) + j] >> (4 * (i % 2))) & 15;
                }
            }
        } else {
            assert_eq!(b.len(), 210);
            w.d = half(&b[208..]);
            w.m = w.d;
            for i in 0..16 {
                w.scale[i] = b[192 + i] as i8 as i16;
                w.min[i] = 32 * w.scale[i];
            }
            for i in 0..256 {
                let j = i % 128;
                let lo = (b[64 * (i / 128) + j % 64] >> (4 * (j / 64))) & 15;
                let hi = (b[128 + 32 * (i / 128) + j % 32] >> (2 * (j / 32))) & 3;
                w.q[i] = lo | (hi << 4);
            }
        }
        w
    }
    fn materialize(&self) -> Vec<f32> {
        (0..256)
            .map(|i| {
                self.d * self.scale[i / 16] as f32 * self.q[i] as f32
                    - self.m * self.min[i / 16] as f32
            })
            .collect()
    }
}
impl Input {
    fn new(a: &[f32]) -> Self {
        let mx = a.iter().map(|x| x.abs()).fold(0f32, f32::max);
        let d = mx / 127.;
        let mut r = Self {
            q: [0; 256],
            sum: [0; 16],
            d,
        };
        if mx > 0. {
            for i in 0..256 {
                let q = (a[i] / d).round().clamp(-127., 127.) as i8;
                r.q[i] = q;
                r.sum[i / 16] += q as i16;
            }
        }
        r
    }
}
#[allow(dead_code)]
fn scalar(w: &Weights, a: &Input) -> (i32, i32) {
    let (mut dot, mut off) = (0, 0);
    for i in 0..16 {
        let mut z = 0;
        for j in i * 16..i * 16 + 16 {
            z += i32::from(w.q[j]) * i32::from(a.q[j]);
        }
        dot += z * i32::from(w.scale[i]);
        off += i32::from(w.min[i]) * i32::from(a.sum[i]);
    }
    (dot, off)
}
#[cfg(all(target_arch = "x86_64", target_feature = "avx2"))]
#[inline(always)]
fn inner(w: &Weights, a: &Input) -> (i32, i32) {
    use std::arch::x86_64::*;
    // Unaligned loads cover 8 complete groups of 32. Pair sums fit i16
    // (2*63*127), and even the full weighted sum fits i32 (256*63*127*128).
    unsafe {
        let mut acc = _mm256_setzero_si256();
        for i in 0..8 {
            let x = _mm256_loadu_si256(w.q.as_ptr().add(32 * i).cast());
            let y = _mm256_loadu_si256(a.q.as_ptr().add(32 * i).cast());
            let pairs = _mm256_maddubs_epi16(x, y);
            let v = _mm256_set_m128i(
                _mm_set1_epi16(w.scale[2 * i + 1]),
                _mm_set1_epi16(w.scale[2 * i]),
            );
            acc = _mm256_add_epi32(acc, _mm256_madd_epi16(pairs, v));
        }
        let m = _mm256_loadu_si256(w.min.as_ptr().cast());
        let s = _mm256_loadu_si256(a.sum.as_ptr().cast());
        let reduce = |v| std::mem::transmute::<__m256i, [i32; 8]>(v).iter().sum();
        (reduce(acc), reduce(_mm256_madd_epi16(m, s)))
    }
}
#[cfg(not(all(target_arch = "x86_64", target_feature = "avx2")))]
use scalar as inner;

struct Matrix {
    width: usize,
    blocks: Vec<Weights>,
}
impl Matrix {
    fn mul(&self, x: &[f32]) -> Vec<f32> {
        assert_eq!(x.len(), self.width);
        let a: Vec<_> = x.chunks_exact(256).map(Input::new).collect();
        self.blocks
            .chunks_exact(a.len())
            .map(|row| {
                let mut r = 0f32;
                for (w, x) in row.iter().zip(&a) {
                    let (sum, off) = inner(w, x);
                    r += (sum as f32 * w.d - off as f32 * w.m) * x.d;
                }
                r
            })
            .collect()
    }
}
struct Model {
    mats: HashMap<String, Matrix>,
    norms: HashMap<String, Vec<f32>>,
}
fn load(p: &str) -> Model {
    let b = std::fs::read(p).unwrap();
    assert_eq!(b.len(), 1107409472);
    let mut model = Model {
        mats: HashMap::new(),
        norms: HashMap::new(),
    };
    for (key, ty, pos, width, rows) in layout() {
        if ty == 0 {
            let v = b[pos..pos + width * 4]
                .chunks_exact(4)
                .map(|q| f32::from_le_bytes(q.try_into().unwrap()))
                .collect();
            model.norms.insert(key.into(), v);
        } else {
            let size = match ty {
                12 => 144,
                14 => 210,
                _ => panic!(),
            };
            let blocks = b[pos..pos + rows * width / 256 * size]
                .chunks_exact(size)
                .map(Weights::new)
                .collect();
            model.mats.insert(key.into(), Matrix { blocks, width });
        }
    }
    model
}
fn norm(a: &mut [f32], g: &[f32]) {
    assert_eq!(a.len(), g.len());
    let k = 1. / (a.iter().map(|x| x * x).sum::<f32>() / a.len() as f32 + 0.000001).sqrt();
    for (x, s) in a.iter_mut().zip(g) {
        *x = (*x * k) * s;
    }
}
fn exp(x: f32) -> f32 {
    // ln(2) range reduction and a fixed Taylor polynomial on [-ln(2)/2, ln(2)/2].
    if x < -80. {
        return 0.;
    }
    let x = x.min(80.);
    let n = (x * std::f32::consts::LOG2_E).round();
    let t = x - n * std::f32::consts::LN_2;
    let mut r = 1.;
    for k in (1..=8).rev() {
        r = 1. + r * t / k as f32;
    }
    r * f32::from_bits(((n as i32 + 127) as u32) << 23)
}
#[derive(Default)]
struct Cache {
    keys: Vec<Vec<f32>>,
    values: Vec<Vec<f32>>,
}
struct Run<'a> {
    model: &'a Model,
    layers: Vec<Cache>,
    rot: [(f32, f32); 64],
}
impl<'a> Run<'a> {
    fn new(model: &'a Model) -> Self {
        Self {
            model,
            layers: (0..28).map(|_| Cache::default()).collect(),
            rot: [(1., 0.); 64],
        }
    }
    fn step(&mut self, token: usize, predict: bool) -> usize {
        let emb = &self.model.mats["token_embd.weight"];
        assert!(token < 151936);
        let mut h: Vec<f32> = emb.blocks[token * 8..token * 8 + 8]
            .iter()
            .flat_map(Weights::materialize)
            .collect();
        for (layer, cache) in self.layers.iter_mut().enumerate() {
            let name = |k: &str| format!("blk.{layer}.{k}.weight");
            let mat = |k: &str, x: &[f32]| self.model.mats[&name(k)].mul(x);
            let scale = |k: &str| &self.model.norms[&name(k)];
            let mut a = h.clone();
            norm(&mut a, scale("attn_norm"));
            let mut q = mat("attn_q", &a);
            let mut k = mat("attn_k", &a);
            let v = mat("attn_v", &a);
            for (xs, sc) in [
                (&mut q, scale("attn_q_norm")),
                (&mut k, scale("attn_k_norm")),
            ] {
                for chunk in xs.chunks_exact_mut(128) {
                    norm(chunk, sc);
                    for (i, &(c, s)) in self.rot.iter().enumerate() {
                        let (x, y) = (chunk[i], chunk[i + 64]);
                        chunk[i] = x * c - y * s;
                        chunk[i + 64] = x * s + y * c;
                    }
                }
            }
            cache.keys.push(k);
            cache.values.push(v);
            let mut mix = vec![0.; 2048];
            for head in 0..16 {
                let t = head * 128;
                let from = (head / 2) * 128;
                let mut scores: Vec<f32> = cache
                    .keys
                    .iter()
                    .map(|key| {
                        let dot = q[t..t + 128]
                            .iter()
                            .zip(&key[from..from + 128])
                            .map(|(x, y)| x * y)
                            .sum::<f32>();
                        dot / 128f32.sqrt()
                    })
                    .collect();
                let max = scores.iter().copied().fold(f32::NEG_INFINITY, f32::max);
                for v in &mut scores {
                    *v = exp(*v - max);
                }
                let d = scores.iter().sum::<f32>();
                for (weight, value) in scores.iter().zip(&cache.values) {
                    let prob = weight / d;
                    for j in 0..128 {
                        mix[t + j] += prob * value[from + j];
                    }
                }
            }
            for (x, y) in h.iter_mut().zip(mat("attn_output", &mix)) {
                *x += y;
            }
            let mut f = h.clone();
            norm(&mut f, scale("ffn_norm"));
            let mut up = mat("ffn_up", &f);
            for (x, g) in up.iter_mut().zip(mat("ffn_gate", &f)) {
                *x *= g / (1. + exp(-g));
            }
            for (x, y) in h.iter_mut().zip(mat("ffn_down", &up)) {
                *x += y;
            }
        }
        for (pair, &(c, s)) in self.rot.iter_mut().zip(&ROT) {
            let (x, y) = *pair;
            let (c, s) = (f32::from_bits(c), f32::from_bits(s));
            *pair = (x * c - y * s, x * s + y * c);
        }
        if !predict {
            return 0;
        }
        norm(&mut h, &self.model.norms["output_norm.weight"]);
        let logits = emb.mul(&h);
        let mut best = 0;
        for (i, &v) in logits.iter().enumerate() {
            assert!(v.is_finite());
            if v > logits[best] {
                best = i;
            }
        }
        best
    }
}
fn bench(model: &Model, prompt: &[usize], count: usize) {
    let mut r = Run::new(model);
    let (&mut_last, prior) = prompt.split_last().unwrap();
    let mut last = mut_last;
    let start = Instant::now();
    for &p in prior {
        r.step(p, false);
    }
    let pre = start.elapsed().as_millis();
    let start = Instant::now();
    let mut ids = vec![];
    for _ in 0..count {
        last = r.step(last, true);
        ids.push(last);
    }
    println!(
        "{{\"prefill_ms\":{},\"decode_ms\":{},\"tokens\":{:?}}}",
        pre,
        start.elapsed().as_millis(),
        ids
    );
}
// Per-seat private socket. A retry can only reuse a slice on an exact
// (prefix, count) match. A cache miss always permits replay from token zero.
fn serve(model: &Model, path: &str) {
    use std::{
        io::{Read, Write},
        os::unix::net::UnixListener,
        time::Duration,
    };
    let listener = UnixListener::bind(path).unwrap();
    let mut run = Run::new(model);
    let mut history = Vec::<usize>::new();
    let mut answer = Vec::<usize>::new();
    for stream in listener.incoming() {
        let Ok(mut stream) = stream else { continue };
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let mut bytes = Vec::new();
        if (&mut stream).take(1278).read_to_end(&mut bytes).is_err()
            || !(5..=1277).contains(&bytes.len())
            || bytes.len() % 4 != 1
            || !(1..=20).contains(&bytes[0])
        {
            continue;
        }
        let count = bytes[0] as usize;
        let prefix: Vec<_> = bytes[1..]
            .chunks_exact(4)
            .map(|c| u32::from_le_bytes(c.try_into().unwrap()) as usize)
            .collect();
        if prefix.len() + count > 320 || prefix.iter().any(|&t| t >= 151936) {
            continue;
        }
        if history != prefix || answer.len() != count {
            if prefix.len() != history.len() + answer.len()
                || !prefix.starts_with(&history)
                || !prefix.ends_with(&answer)
                || answer.is_empty()
            {
                run = Run::new(model);
                for &id in &prefix[..prefix.len() - 1] {
                    run.step(id, false);
                }
            }
            history = prefix;
            answer.clear();
            let mut last = *history.last().unwrap();
            for _ in 0..count {
                last = run.step(last, true);
                answer.push(last);
            }
        }
        let reply: Vec<_> = answer
            .iter()
            .flat_map(|&id| (id as u32).to_le_bytes())
            .collect();
        let _ = stream.write_all(&reply);
    }
}
fn main() {
    let args: Vec<_> = std::env::args().collect();
    if args[2] == "serve" {
        return serve(&load(&args[1]), &args[3]);
    }
    let n: usize = args[2].parse().unwrap();
    assert!(n == 1 || n == 4);
    let model = load(&args[1]);
    for line in std::io::stdin().lines() {
        let req: Vec<usize> = line
            .unwrap()
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        assert!((2..=81).contains(&req.len()) && (1..=240).contains(&req[0]));
        std::thread::scope(|s| {
            for _ in 0..n {
                s.spawn(|| bench(&model, &req[1..], req[0]));
            }
        });
    }
}

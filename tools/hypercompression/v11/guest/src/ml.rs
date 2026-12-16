// FIPS 204 ML-DSA-65 and ML-DSA-87. NTT butterflies on canonical [0,q) residues.

use sha3::{
    digest::{ExtendableOutput, Update, XofReader},
    Shake256,
};
const Q: u32 = 8380417;
type P = [u32; 256];
const fn pow(a: u64, mut n: u32) -> u32 {
    let mut r = 1u64;
    while n > 0 {
        r = r * a % Q as u64;
        n -= 1;
    }
    r as u32
}
const fn roots() -> P {
    let mut z = [0; 256];
    let mut i = 0;
    while i < 256 {
        let p = pow(1753, (i as u8).reverse_bits() as u32);
        z[i] = ((p as u64) << 32).rem_euclid(Q as u64) as u32;
        i += 1;
    }
    z
}
const Z: P = roots();
#[inline(always)]
fn sub(a: u32, b: u32) -> u32 {
    if a < b {
        a + Q - b
    } else {
        a - b
    }
}
#[inline(always)]
fn add(a: u32, b: u32) -> u32 {
    let s = a + b;
    if s >= Q {
        s - Q
    } else {
        s
    }
}
#[inline(always)]
fn mont(a: u32, b: u32) -> u32 {
    reduce(a as u64 * b as u64)
}
#[inline(always)]
fn reduce(t: u64) -> u32 {
    let m = (t as u32).wrapping_mul(58728449);
    sub((t >> 32) as u32, ((m as u64 * Q as u64) >> 32) as u32)
}
fn ntt(f: &mut P) {
    let mut k = 0;
    for level in 0..8 {
        let half = 128 >> level;
        for block in f.chunks_exact_mut(2 * half) {
            k += 1;
            let (left, right) = block.split_at_mut(half);
            for (a, b) in left.iter_mut().zip(right) {
                let t = mont(Z[k], *b);
                *b = sub(*a, t);
                *a = add(*a, t);
            }
        }
    }
}
fn inverse_product(f: &mut P) {
    let mut k = 256;
    for level in 0..8 {
        let half = 1 << level;
        for block in f.chunks_exact_mut(2 * half) {
            k -= 1;
            let (left, right) = block.split_at_mut(half);
            for (a, b) in left.iter_mut().zip(right) {
                let t = *b;
                *b = mont(Z[k], sub(t, *a));
                *a = add(*a, t);
            }
        }
    }
    for a in f {
        *a = mont(*a, 41978);
    } // R^2/256
}
fn shake(parts: &[&[u8]]) -> [u8; 64] {
    let mut s = Shake256::default();
    for p in parts {
        s.update(p);
    }
    let mut b = [0; 64];
    s.finalize_xof().read(&mut b);
    b
}
fn challenge(seed: &[u8], tau: usize) -> P {
    let mut s = Shake256::default();
    s.update(seed);
    let mut x = s.finalize_xof();
    let mut bits = [0; 8];
    x.read(&mut bits);
    let mut signs = u64::from_le_bytes(bits);
    let mut p = [0; 256];
    for i in 256 - tau..256 {
        let mut j = [255];
        loop {
            x.read(&mut j);
            if j[0] as usize <= i {
                break;
            }
        }
        let idx = j[0] as usize;
        p[i] = p[idx];
        p[idx] = if signs & 1 == 0 { 1 } else { Q - 1 };
        signs >>= 1;
    }
    ntt(&mut p);
    p
}
fn high(w: u32, hint: bool) -> u8 {
    let hi = (w + 261887) / 523776;
    if !hint {
        return (hi & 15) as u8;
    }
    let positive = hi != 16 && w > hi * 523776;
    ((hi + if positive { 1 } else { 15 }) & 15) as u8
}
pub fn verify<
    const K: usize,
    const L: usize,
    const C: usize,
    const TAU: usize,
    const BETA: u32,
    const O: usize,
>(
    table: &[u8],
    seat: usize,
    ctx: &[u8],
    msg: &[u8],
    sig: &[u8],
) {
    assert!(seat < 12 && sig.len() == C + L * 640 + O + K);
    let base = seat * (64 + K * (L + 1) * 1024);
    let mut z = [[0u32; 256]; L];
    for (poly, raw) in z.iter_mut().zip(sig[C..C + L * 640].chunks_exact(640)) {
        for (pair, t) in poly.chunks_exact_mut(2).zip(raw.chunks_exact(5)) {
            let u = t[0] as u32 + ((t[1] as u32) << 8) + (((t[2] & 15) as u32) << 16);
            let v = (t[2] >> 4) as u32 + ((t[3] as u32) << 4) + ((t[4] as u32) << 12);
            for (r, x) in pair.iter_mut().zip([u, v]) {
                assert!(x > BETA && x < 1048576 - BETA);
                *r = sub(524288, x);
            }
        }
        ntt(poly);
    }
    let c = challenge(&sig[..C], TAU);
    let hints = &sig[C + L * 640..];
    let mut w1 = [0u8; 1024];
    let mut start = 0;
    for k in 0..K {
        let end = hints[O + k] as usize;
        assert!(start <= end && end <= O);
        let mut hint = [false; 256];
        for j in start..end {
            assert!(j == start || hints[j - 1] < hints[j]);
            hint[hints[j] as usize] = true;
        }
        start = end;
        let mut w = [0u32; 256];
        // Roster is pinned. The final factor is -NTT(t1 << 13).
        // One reduction per eight-term dot. 8(q-1)^2 < q*2^32.
        let mut dot = [0u64; 256];
        for (j, poly) in z.iter().chain([&c]).enumerate() {
            let off = base + 64 + (k * (L + 1) + j) * 1024;
            let table = &table[off..off + 1024];
            for ((a, x), b) in dot.iter_mut().zip(poly).zip(table.chunks_exact(4)) {
                *a += *x as u64 * u32::from_le_bytes(b.try_into().unwrap()) as u64;
            }
        }
        for (a, d) in w.iter_mut().zip(dot) {
            *a = reduce(d);
        }
        inverse_product(&mut w);
        for i in 0..256 {
            w1[k * 128 + i / 2] |= high(w[i], hint[i]) << (4 * (i % 2));
        }
    }
    assert!(hints[start..O].iter().all(|&x| x == 0));
    let mu = shake(&[&table[base..base + 64], &[0, ctx.len() as u8], ctx, msg]);
    assert_eq!(&shake(&[&mu, &w1[..K * 128]])[..C], &sig[..C]);
}
pub fn legacy(seat: usize, ctx: &[u8], msg: &[u8], sig: &[u8]) {
    verify::<6, 5, 48, 49, 196, 55>(include_bytes!("ml65.bin"), seat, ctx, msg, sig);
}
pub fn paired(seat: usize, ctx: &[u8], msg: &[u8], sig: &[u8]) {
    verify::<8, 7, 64, 60, 120, 75>(include_bytes!("ml87.bin"), seat, ctx, msg, sig);
}

//! Exact AVX2 dot product for the disposable 100-token trial.
use std::arch::x86_64::*;

pub(super) struct Packed {
    low: Vec<i16>,
    extra: Vec<(usize, i64)>,
}
impl Packed {
    pub(super) fn new(input: &[i64]) -> Self {
        assert!(matches!(input.len(), 768 | 3072));
        let mut low = Vec::with_capacity(input.len());
        let mut extra = Vec::new();
        for (i, &x) in input.iter().enumerate() {
            let y = x as i16;
            low.push(y);
            if i64::from(y) != x {
                extra.push((i, x.wrapping_sub(i64::from(y))));
            }
        }
        Self { low, extra }
    }
    #[inline(always)]
    pub(super) fn dot(&self, row: &[u8]) -> i64 {
        assert_eq!(row.len(), self.low.len());
        // SAFETY: This module is compiled only for AVX2. Both inputs have
        // equal length, an exact multiple of 64. All loads are unaligned
        // and cover 16 in-bounds values. Even at 3072 columns the combined
        // worst-case lane is 384 * 128 * 32768 = 1,610,612,736 (< 2^31).
        let lanes: [i32; 8] = unsafe {
            let mut sums = [_mm256_setzero_si256(); 4];
            for i in (0..row.len()).step_by(64) {
                for (k, sum) in sums.iter_mut().enumerate() {
                    let index = i + 16 * k;
                    let weights = _mm_loadu_si128(row.as_ptr().add(index).cast());
                    let input = _mm256_loadu_si256(self.low.as_ptr().add(index).cast());
                    *sum = _mm256_add_epi32(
                        *sum,
                        _mm256_madd_epi16(_mm256_cvtepi8_epi16(weights), input),
                    );
                }
            }
            let merged = _mm256_add_epi32(
                _mm256_add_epi32(sums[0], sums[1]),
                _mm256_add_epi32(sums[2], sums[3]),
            );
            std::mem::transmute::<__m256i, [i32; 8]>(merged)
        };
        let mut dot = lanes.into_iter().map(i64::from).sum::<i64>();
        // Restore every bit omitted by packing. Never clip a large activation.
        for &(i, residual) in &self.extra {
            dot = dot.wrapping_add(residual.wrapping_mul(i64::from(row[i] as i8)));
        }
        dot
    }
}

#[cfg(test)]
mod tests {
    use super::Packed;
    #[test]
    fn lane_bounds_and_residuals() {
        let mut rng = 0x53b93e2018d7u64;
        let mut rand = || {
            rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1);
            rng >> 24
        };
        for n in [768, 3072] {
            for case in 0..512 {
                let row: Vec<u8> = (0..n)
                    .map(|_| if case < 4 { 128 } else { rand() as u8 })
                    .collect();
                let x: Vec<i64> = (0..n)
                    .map(|_| match case {
                        0 => -32768,
                        1 => 32767,
                        2 => -32769,
                        3 => 32768,
                        _ => ((rand() & 0xfffff) as i64) - 524288,
                    })
                    .collect();
                let expected: i64 = x
                    .iter()
                    .zip(&row)
                    .map(|(&v, &b)| v * i64::from(b as i8))
                    .sum();
                assert_eq!(Packed::new(&x).dot(&row), expected);
            }
        }
    }
}

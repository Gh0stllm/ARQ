use p3_air::{Air, AirBuilder, BaseAir, WindowAccess};
use p3_field::PrimeField64;
use p3_keccak_air::{KeccakAir, KeccakCols, NUM_KECCAK_COLS};
use p3_matrix::dense::RowMajorMatrix;
use std::borrow::Borrow;

pub type State = [u64; 25];
#[derive(Clone)]
pub struct Step {
    pub initial: State, // The 32-byte node is zeroed on continuation rows.
    pub first: bool,
    pub right: bool,
    pub end: Option<[u8; 32]>,
}
pub struct Wots(pub Vec<Step>);
impl Wots {
    pub fn new(raw: &[u8], limit: usize) -> Self {
        assert_eq!(raw.len(), 4385);
        assert!((1..=67).contains(&limit));
        let mut digits = [0u8; 67];
        for (i, b) in raw[65..97].iter().enumerate() {
            digits[2 * i] = b >> 4;
            digits[2 * i + 1] = b & 15;
        }
        let sum: u32 = digits[..64].iter().map(|x| 15 - *x as u32).sum();
        for i in 0..3 {
            digits[64 + i] = ((sum >> (8 - 4 * i)) & 15) as u8;
        }
        assert_eq!(&raw[49..53], &[0; 4]); // WOTS_HASH
        let mut steps = Vec::new();
        for (i, &digit) in digits[..limit].iter().enumerate() {
            let j = 97 + 32 * i;
            let start = &raw[j..j + 32];
            let endpoint: [u8; 32] = raw[j + 2144..j + 2176].try_into().unwrap();
            if digit == 15 {
                assert_eq!(start, endpoint);
                continue;
            }
            for t in digit..15 {
                let mut b = [0u8; 200];
                b[..64].copy_from_slice(&raw[1..65]);
                b[56..60].copy_from_slice(&(i as u32).to_be_bytes());
                b[60..64].copy_from_slice(&(t as u32).to_be_bytes());
                if t == digit {
                    b[64..96].copy_from_slice(start);
                }
                b[96] = 31;
                b[135] = 128;
                let initial = std::array::from_fn(|k| {
                    u64::from_le_bytes(b[k * 8..k * 8 + 8].try_into().unwrap())
                });
                steps.push(Step {
                    initial,
                    first: t == digit,
                    right: false,
                    end: (t == 14).then_some(endpoint),
                });
            }
        }
        assert!(!steps.is_empty());
        Self(steps)
    }
    pub fn inputs(&self) -> Vec<State> {
        let mut last = [0; 4];
        self.0
            .iter()
            .map(|s| {
                let mut a = s.initial;
                if !s.first {
                    let j = if s.right { 12 } else { 8 };
                    a[j..j + 4].copy_from_slice(&last);
                }
                let input = a;
                keccak::f1600(&mut a);
                last.copy_from_slice(&a[..4]);
                if let Some(e) = s.end {
                    for i in 0..4 {
                        assert_eq!(last[i].to_le_bytes(), e[8 * i..8 * i + 8]);
                    }
                }
                input
            })
            .collect()
    }
}
const W: usize = 121;
impl<F: PrimeField64> BaseAir<F> for Wots {
    fn width(&self) -> usize {
        NUM_KECCAK_COLS
    }
    fn preprocessed_width(&self) -> usize {
        W
    }
    fn preprocessed_trace(&self) -> Option<RowMajorMatrix<F>> {
        let mut table = vec![F::ZERO; W * (24 * self.0.len()).next_power_of_two()];
        for (i, s) in self.0.iter().enumerate() {
            let r = &mut table[(24 * i + 23) * W..][..W];
            r[0] = F::ONE;
            r[119] = F::from_bool(!s.first && s.right);
            if s.end.is_none() {
                assert!(!self.0[i + 1].first);
                r[120] = F::from_bool(self.0[i + 1].right);
            }
            r[1] = F::from_bool(s.first);
            r[2] = F::from_bool(s.end.is_some());
            for k in 0..100 {
                r[3 + k] = F::from_u16((s.initial[k / 4] >> (16 * (k % 4))) as u16);
            }
            if let Some(e) = s.end {
                for k in 0..16 {
                    r[103 + k] = F::from_u16(u16::from_le_bytes([e[2 * k], e[2 * k + 1]]));
                }
            }
        }
        Some(RowMajorMatrix::new(table, W))
    }
}
impl<AB: AirBuilder> Air<AB> for Wots
where
    AB::F: PrimeField64,
{
    fn eval(&self, b: &mut AB) {
        KeccakAir {}.eval(b);
        let main = b.main();
        let a: &KeccakCols<AB::Var> = main.current_slice().borrow();
        let next: &KeccakCols<AB::Var> = main.next_slice().borrow();
        let p: [AB::Var; W] = b.preprocessed().current_slice().try_into().unwrap();
        b.when(p[0]).assert_one(a.step_flags[23]);
        for k in 0..100 {
            let input = a.preimage[k / 20][k / 4 % 5][k % 4];
            let flag = match k {
                32..48 => p[1] + p[119],
                48..64 => p[0] - p[119],
                _ => p[0].into(),
            };
            b.when(flag).assert_eq(input, p[3 + k]);
        }
        for k in 0..16 {
            let y = a.a_prime_prime_prime(0, k / 4, k % 4);
            b.when(p[2]).assert_eq(y, p[103 + k]);
            let dest = next.preimage[(k + 32) / 20][(k + 32) / 4 % 5][k % 4];
            let right = next.preimage[(k + 48) / 20][(k + 48) / 4 % 5][k % 4];
            b.when(p[0] - p[2] - p[120]).assert_eq(y, dest);
            b.when(p[120]).assert_eq(y, right);
        }
    }
}

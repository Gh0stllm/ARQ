// FIPS 205 SHAKE-256s verification only. Fixed parameter set, little endian lanes.

use sha3::{
    digest::{ExtendableOutput, Update, XofReader},
    Shake256,
};
type Node = [u8; 32];
fn shake<const N: usize>(parts: &[&[u8]]) -> [u8; N] {
    let mut x = Shake256::default();
    for p in parts {
        x.update(p);
    }
    let mut out = [0; N];
    x.finalize_xof().read(&mut out);
    out
}
fn address(layer: u32, tree: u64, kind: u32, leaf: u32, h: u32, index: u32) -> Node {
    let mut b = [0; 32];
    b[..4].copy_from_slice(&layer.to_be_bytes());
    b[8..16].copy_from_slice(&tree.to_be_bytes());
    b[16..20].copy_from_slice(&kind.to_be_bytes());
    b[20..24].copy_from_slice(&leaf.to_be_bytes());
    b[24..28].copy_from_slice(&h.to_be_bytes());
    b[28..].copy_from_slice(&index.to_be_bytes());
    b
}
// SHAKE256 for seed || ADRS || one or two 32-byte nodes fits one rate block.
#[inline(always)]
fn short(seed: &[u8], addr: Node, left: &[u8], right: Option<&[u8]>) -> Node {
    let mut lanes = [0u64; 25];
    for i in 0..4 {
        let j = i * 8;
        lanes[i] = u64::from_le_bytes(seed[j..j + 8].try_into().unwrap());
        lanes[i + 4] = u64::from_le_bytes(addr[j..j + 8].try_into().unwrap());
        lanes[i + 8] = u64::from_le_bytes(left[j..j + 8].try_into().unwrap());
        if let Some(r) = right {
            lanes[i + 12] = u64::from_le_bytes(r[j..j + 8].try_into().unwrap());
        }
    }
    lanes[if right.is_some() { 16 } else { 12 }] = 0x1f;
    lanes[16] |= 1 << 63;
    keccak::f1600(&mut lanes);
    let mut out = [0; 32];
    for i in 0..4 {
        out[i * 8..i * 8 + 8].copy_from_slice(&lanes[i].to_le_bytes());
    }
    out
}
fn climb(
    seed: &[u8],
    layer: u32,
    tree: u64,
    kind: u32,
    leaf: u32,
    mut idx: u32,
    mut x: Node,
    path: &[u8],
) -> Node {
    for (i, n) in path.chunks_exact(32).enumerate() {
        let addr = address(layer, tree, kind, leaf, i as u32 + 1, idx >> 1);
        x = if idx & 1 == 0 {
            short(seed, addr, &x, Some(n))
        } else {
            short(seed, addr, n, Some(&x))
        };
        idx >>= 1;
    }
    x
}
pub fn verify(seat: usize, ctx: &[u8], msg: &[u8], sig: &[u8]) {
    assert!(seat < 12);
    let pk = &include_bytes!("slh.bin")[seat * 64..(seat + 1) * 64];
    let seed = &pk[..32];
    assert_eq!(sig.len(), 29792);
    let d: [u8; 47] = shake(&[&sig[..32], pk, &[0, ctx.len() as u8], ctx, msg]);
    let mut tree = u64::from_be_bytes(d[38..46].try_into().unwrap()) & 0x00ff_ffff_ffff_ffff;
    let mut leaf = d[46] as u32;
    let mut roots = [0; 22 * 32];
    for i in 0..22 {
        let o = 14 * i;
        let j = o / 8;
        let bits = u32::from_be_bytes([0, d[j], d[j + 1], d[j + 2]]);
        let idx = ((bits >> (10 - o % 8)) & 16383) | ((i as u32) << 14);
        let pos = 32 + i * 480;
        let x = short(
            seed,
            address(0, tree, 3, leaf, 0, idx),
            &sig[pos..pos + 32],
            None,
        );
        let root = climb(seed, 0, tree, 3, leaf, idx, x, &sig[pos + 32..pos + 480]);
        roots[i * 32..i * 32 + 32].copy_from_slice(&root);
    }
    let mut node: Node = shake(&[seed, &address(0, tree, 4, leaf, 0, 0), &roots]);
    for layer in 0..8u32 {
        let pos = 10592 + 2400 * layer as usize;
        let mut digits = [0u8; 67];
        let mut sum = 0;
        for (j, x) in node.iter().enumerate() {
            digits[2 * j] = x >> 4;
            digits[2 * j + 1] = x & 15;
            sum += 30 - (x >> 4) as u32 - (x & 15) as u32;
        }
        for i in 0..3 {
            digits[64 + i] = ((sum >> (8 - 4 * i)) & 15) as u8;
        }
        let mut chains = [0; 2144];
        for i in 0..67 {
            let j = pos + i * 32;
            let mut x: Node = sig[j..j + 32].try_into().unwrap();
            if digits[i] < 15 {
                let mut lanes = [0u64; 25];
                let mut prefix = [0u64; 8];
                let addr = address(layer, tree, 0, leaf, i as u32, 0);
                for j in 0..4 {
                    prefix[j] = u64::from_le_bytes(seed[j * 8..j * 8 + 8].try_into().unwrap());
                    prefix[j + 4] = u64::from_le_bytes(addr[j * 8..j * 8 + 8].try_into().unwrap());
                    lanes[j] = u64::from_le_bytes(x[j * 8..j * 8 + 8].try_into().unwrap());
                }
                for t in digits[i]..15 {
                    lanes.copy_within(0..4, 8);
                    lanes[..8].copy_from_slice(&prefix);
                    lanes[7] |= (t as u64) << 56;
                    lanes[12..].fill(0);
                    lanes[12] = 31;
                    lanes[16] = 1 << 63;
                    keccak::f1600(&mut lanes);
                }
                for j in 0..4 {
                    x[j * 8..j * 8 + 8].copy_from_slice(&lanes[j].to_le_bytes());
                }
            }
            chains[i * 32..i * 32 + 32].copy_from_slice(&x);
        }
        let x = shake(&[seed, &address(layer, tree, 1, leaf, 0, 0), &chains]);
        node = climb(
            seed,
            layer,
            tree,
            2,
            0,
            leaf,
            x,
            &sig[pos + 2144..pos + 2400],
        );
        leaf = (tree & 255) as u32;
        tree >>= 8;
    }
    assert_eq!(node, pk[32..]);
}

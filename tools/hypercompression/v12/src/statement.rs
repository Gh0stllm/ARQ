// FIPS 205 SHAKE-256s verification only. Fixed parameter set, little endian lanes.

use sha3::{
    Shake256,
    digest::{ExtendableOutput, Update, XofReader},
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
fn short(
    steps: &mut Vec<Step>,
    first: bool,
    carry_right: bool,
    final_step: bool,
    seed: &[u8],
    addr: Node,
    left: &[u8],
    right: Option<&[u8]>,
) -> Node {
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
    let mut initial = lanes;
    if !first {
        let j = if carry_right { 12 } else { 8 };
        initial[j..j + 4].fill(0);
    }
    keccak::f1600(&mut lanes);
    let mut out = [0; 32];
    for i in 0..4 {
        out[i * 8..i * 8 + 8].copy_from_slice(&lanes[i].to_le_bytes());
    }
    steps.push(Step {
        initial,
        first,
        right: carry_right,
        end: final_step.then_some(out),
    });
    out
}
fn climb(
    steps: &mut Vec<Step>,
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
            short(
                steps,
                kind == 2 && i == 0,
                false,
                i + 1 == path.len() / 32,
                seed,
                addr,
                &x,
                Some(n),
            )
        } else {
            short(
                steps,
                kind == 2 && i == 0,
                true,
                i + 1 == path.len() / 32,
                seed,
                addr,
                n,
                Some(&x),
            )
        };
        idx >>= 1;
    }
    x
}
use crate::wots::{Step, Wots};
pub const HASHES: [&str; 8] = [
    "cc0c780f1ce9c2990a39f2e535662cc234dc1ccbdaa9f86000e341fb9b9f3ebb",
    "bd47962a0dd14cb76afa3a7e67dd584e63aae243e69b014a488cff8d277008d7",
    "d60defce1ff704fda9639a6dfaf3b1deed283db8ec47659de0a17ff83e924743",
    "35176a7f242f47d112fe32526ca9507ce8f399bd7b83a0aeee80510c48a788b0",
    "dcfcfea513f06a0272f7a919e88900828b54772463f0e58b7cce13c44a3c9135",
    "bec7400df957b990ca908d3e1361a12b045a9e719ef92dc10039556f82c748be",
    "77cc4051cd27536a867c5c38f71fa45a7eb498ef2e29b1588f715b322960c263",
    "f49f7813795878d4a1c539023fcd6cf8dca85da8a04787e2b82d50925df01d0f",
];
pub fn build(raw: &[u8], pilot: bool) -> Wots {
    assert_eq!(raw.len(), 47211);
    let pk = &raw[..64];
    let msg = &raw[64..267];
    let sig = &raw[267..30059];
    let endpoints = &raw[30059..];
    let seat = msg[202] as usize;
    assert!(seat < 12);
    let ctx = b"ARQ_CAT5_BLOCK_V1";
    assert_eq!(&msg[..17], ctx);
    let mut steps = vec![];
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
            &mut steps,
            true,
            false,
            false,
            seed,
            address(0, tree, 3, leaf, 0, idx),
            &sig[pos..pos + 32],
            None,
        );
        let root = climb(
            &mut steps,
            seed,
            0,
            tree,
            3,
            leaf,
            idx,
            x,
            &sig[pos + 32..pos + 480],
        );
        roots[i * 32..i * 32 + 32].copy_from_slice(&root);
    }
    let mut node: Node = shake(&[seed, &address(0, tree, 4, leaf, 0, 0), &roots]);
    if pilot {
        steps.clear();
    }
    for layer in 0..8u32 {
        let pos = 10592 + 2400 * layer as usize;
        let chains = &endpoints[layer as usize * 2144..(layer as usize + 1) * 2144];
        let layer_public = [
            &[seat as u8][..],
            seed,
            &address(layer, tree, 0, leaf, 0, 0),
            &node,
            &sig[pos..pos + 2144],
            chains,
        ]
        .concat();
        steps.extend(Wots::new(&layer_public, 67).0);
        let x = shake(&[seed, &address(layer, tree, 1, leaf, 0, 0), chains]);
        node = climb(
            &mut steps,
            seed,
            layer,
            tree,
            2,
            0,
            leaf,
            x,
            &sig[pos + 2144..pos + 2400],
        );
        if pilot {
            return Wots(steps);
        }
        leaf = (tree & 255) as u32;
        tree >>= 8;
    }
    assert_eq!(node, pk[32..]);
    Wots(steps)
}

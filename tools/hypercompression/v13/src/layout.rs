// Public journal: image ID, inclusive bounds, endpoints, counts and tree digest.
pub type Journal = [u32; 36];
pub fn join(a: Journal, b: Journal) -> Journal {
    assert_eq!(a[..8], b[..8]);
    assert!(
        1 <= a[8]
            && a[8] <= a[9]
            && a[9] < 100000
            && a[9] + 1 == b[8]
            && b[8] <= b[9]
            && b[9] <= 100000
    );
    assert_eq!(a[9], (a[8] + b[9]) / 2);
    assert_eq!(a[18..26], b[10..18]);
    let mut x = a;
    x[9] = b[9];
    x[18..26].copy_from_slice(&b[18..26]);
    for i in 26..28 {
        x[i] = a[i].checked_add(b[i]).unwrap();
    }
    let mut pre = vec![0x33314a48];
    pre.extend(a);
    pre.extend(b);
    x[28..].copy_from_slice(&digest(&pre));
    x
}
pub fn leaf(
    id: [u32; 8],
    h: u32,
    n: u32,
    body: [u32; 8],
    p: [u32; 8],
    r: [u32; 8],
    m: u32,
) -> Journal {
    let mut x = [0; 36];
    x[..8].copy_from_slice(&id);
    x[8] = h;
    x[9] = h;
    x[10..18].copy_from_slice(&p);
    x[18..26].copy_from_slice(&r);
    x[26] = (m & 65535).count_ones();
    x[27] = (m >> 16).count_ones();
    let mut pre = vec![0x33314c48, h, n, m];
    pre.extend(body);
    pre.extend(p);
    pre.extend(r);
    x[28..].copy_from_slice(&digest(&pre));
    x
}
pub fn words(b: &[u8]) -> [u32; 8] {
    assert_eq!(b.len(), 32);
    core::array::from_fn(|i| u32::from_le_bytes(b[4 * i..4 * i + 4].try_into().unwrap()))
}
// Fuse contiguous leaves with the same canonical split used by recursive nodes.
pub const MAX_BATCH: u32 = 8;
pub fn fold(batch: &[Journal]) -> Journal {
    assert!(!batch.is_empty() && batch.len() <= MAX_BATCH as usize);
    if batch.len() == 1 {
        assert_eq!(batch[0][8], batch[0][9]);
        return batch[0];
    }
    let split = (batch.len() + 1) / 2;
    join(fold(&batch[..split]), fold(&batch[split..]))
}

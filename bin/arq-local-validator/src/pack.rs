// Local staging tool for ordered, already-signed wallet envelopes.
use super::*;

pub(super) fn assemble(db: &str, output: &str, paths: &[String]) -> Result<()> {
    use arq_state::batch::{MAX_BYTES, MAX_TRANSFERS, pack};
    use std::fs::OpenOptions;
    ensure!(
        (1..=MAX_TRANSFERS).contains(&paths.len()),
        "invalid number of transfers"
    );
    let mut total = 0;
    let mut signed = Vec::with_capacity(paths.len());
    for path in paths {
        let mut raw = Vec::new();
        File::open(path)?.take(60_001).read_to_end(&mut raw)?;
        total += raw.len() + 4;
        ensure!(
            raw.len() <= 60_000 && total <= MAX_BYTES,
            "too much signed input"
        );
        signed.push(raw);
    }
    let body = pack(&signed)?;
    drop(signed);
    let mut ledger = Store::read_snapshot(Path::new(db))?;
    let receipt = apply_body(&mut ledger, &body, None)?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output)?;
    file.write_all(&body)?;
    file.sync_all()?;
    println!(
        "height={} entries={} bytes={} tx={} root={}",
        receipt.height,
        paths.len(),
        body.len(),
        hex::encode(receipt.tx_id),
        hex::encode(receipt.root)
    );
    Ok(())
}

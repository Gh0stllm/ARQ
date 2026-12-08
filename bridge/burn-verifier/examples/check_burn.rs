use anyhow::{Context, Result, ensure};
use arq_burn_verifier::verify_burn;
use std::{fmt::Write, fs::File, io::Read};

fn hex(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        write!(output, "{byte:02x}").expect("writing to a string");
    }
    output
}

fn main() -> Result<()> {
    let mut args = std::env::args().skip(1);
    let archive = args.next().context("missing archive")?;
    let arg = args.next().context("missing enrolled escrow")?;
    let text = arg.strip_prefix("0x").unwrap_or(&arg);
    ensure!(
        text.len() == 40 && text.bytes().all(|c| c.is_ascii_hexdigit()),
        "invalid escrow"
    );
    let mut escrow = [0; 20];
    for (i, byte) in escrow.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[2 * i..2 * i + 2], 16)?;
    }
    let mut certificate = Vec::new();
    File::open(archive)?
        .take(220_001)
        .read_to_end(&mut certificate)?;
    ensure!(certificate.len() <= 220_000, "oversize certificate");
    let (id, recipient, units) = verify_burn(&certificate, escrow)?;
    println!(
        "{{\"burnId\":\"0x{}\",\"recipient\":\"0x{}\",\"units\":\"{units}\"}}",
        hex(&id),
        hex(&recipient)
    );
    Ok(())
}

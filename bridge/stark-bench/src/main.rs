use std::io::{Read, Write};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut archive = Vec::new();
    std::io::stdin().take(220001).read_to_end(&mut archive)?;
    let statement = arq_stark_bench::public_statement(&archive).ok_or("invalid burn archive")?;
    std::io::stdout().write_all(&statement)?;
    Ok(())
}

//! Durable, signed messages for a single interrupted height on the local fleet.
//! One writer per (round directory, seat, phase), serialized by the seat service lock.
use super::*;
use arq_consensus::certificates::Phase;
use std::path::PathBuf;

const MAX_MESSAGE: u64 = 60_000;

fn path(bus: &Path, seat: usize, phase: &str) -> PathBuf {
    bus.join(format!("resume-{seat}-{phase}"))
}

pub fn exists(bus: &Path, seat: usize, phase: &str) -> Result<bool> {
    Ok(path(bus, seat, phase).try_exists()?)
}

pub fn persist(bus: &Path, seat: usize, phase: &str, bytes: &[u8]) -> Result<()> {
    let dst = path(bus, seat, phase);
    let tmp = dst.with_extension("next");
    let mut file = File::create(&tmp)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    fs::rename(tmp, dst)?;
    File::open(bus)?.sync_all()?;
    Ok(())
}

pub fn load(bus: &Path, seat: usize, phase: &str) -> Result<Vec<u8>> {
    let end = Instant::now() + Duration::from_secs(12);
    loop {
        match File::open(path(bus, seat, phase)) {
            Ok(file) => {
                let mut bytes = Vec::new();
                file.take(MAX_MESSAGE + 1).read_to_end(&mut bytes)?;
                ensure!(bytes.len() as u64 <= MAX_MESSAGE, "oversized recovery message");
                return Ok(bytes);
            }
            Err(e) if e.kind() == ErrorKind::NotFound && Instant::now() < end => {
                std::thread::sleep(Duration::from_millis(80));
            }
            Err(e) => return Err(e).context(format!("waiting for seat {seat} {phase}")),
        }
    }
}

pub fn signature(bytes: &[u8]) -> Result<Signatures> {
    let mut reader = Reader(bytes);
    let signature = Signatures::read(&mut reader)?;
    reader.finish()?;
    Ok(signature)
}

pub fn label(ballot: &Ballot) -> &'static str {
    match ballot.phase {
        Phase::Prevote => "prevote",
        Phase::Precommit => "precommit",
    }
}

pub fn certificate(bus: &Path, online: &BTreeSet<usize>, ballot: Ballot) -> Result<Certificate> {
    let mut votes = Vec::new();
    for &seat in online {
        votes.push(Attestation {
            voter: seat as u16,
            signature: signature(&load(bus, seat, label(&ballot))?)?,
        });
    }
    Ok(Certificate { ballot, votes })
}

use anyhow::{Result, anyhow, ensure};
use arq_types::{Id, hash};
use chacha20poly1305::{
    ChaCha20Poly1305, KeyInit, Nonce,
    aead::{Aead, Payload},
};
use hkdf::Hkdf;
use sha3::Sha3_256;
use std::io::{Read, Write};
use zeroize::Zeroizing;

const RECORD_LIMIT: usize = 65536;
const SESSION_LIMIT: u64 = 1 << 20;
struct Direction {
    cipher: ChaCha20Poly1305,
    counter: u64,
}
impl Direction {
    fn new(k: &[u8]) -> Self {
        Self {
            cipher: ChaCha20Poly1305::new_from_slice(k).expect("32-byte key"),
            counter: 0,
        }
    }
    fn nonce(&self) -> Result<Nonce> {
        ensure!(self.counter < SESSION_LIMIT, "session renewal required");
        let mut n = [0; 12];
        n[4..].copy_from_slice(&self.counter.to_be_bytes());
        Ok(n.into())
    }
}
pub struct Session<S> {
    io: S,
    tx: Direction,
    rx: Direction,
    binding: Id,
    failed: bool,
}
impl<S: Read + Write> Session<S> {
    pub(crate) fn derive(
        io: S,
        dh: &[u8; 32],
        kem: &[u8],
        transcript: &[u8],
        initiator: bool,
    ) -> Result<Self> {
        let binding = hash(&[b"ARQ_TRANSPORT_TRANSCRIPT_V1", transcript]);
        ensure!(kem.len() == 32, "wrong KEM secret");
        let mut ikm = Zeroizing::new([0u8; 64]);
        ikm[..32].copy_from_slice(dh);
        ikm[32..].copy_from_slice(kem);
        let hk = Hkdf::<Sha3_256>::new(Some(&binding), &ikm[..]);
        let direction = |label: &[u8]| -> Result<Direction> {
            let mut key = Zeroizing::new([0u8; 32]);
            hk.expand(label, &mut key[..])
                .map_err(|_| anyhow!("HKDF expansion"))?;
            Ok(Direction::new(&key[..]))
        };
        let i = direction(b"ARQ_I_TO_R_V1")?;
        let r = direction(b"ARQ_R_TO_I_V1")?;
        let (tx, rx) = if initiator { (i, r) } else { (r, i) };
        Ok(Self {
            io,
            tx,
            rx,
            binding,
            failed: false,
        })
    }
    pub fn send(&mut self, msg: &[u8]) -> Result<()> {
        ensure!(
            !self.failed && msg.len() <= RECORD_LIMIT,
            "session closed or record too large"
        );
        self.failed = true;
        let hdr = ((msg.len() + 16) as u32).to_le_bytes();
        let aad = [&self.binding[..], &hdr].concat();
        let out = self
            .tx
            .cipher
            .encrypt(&self.tx.nonce()?, Payload { msg, aad: &aad })
            .map_err(|_| anyhow!("record encryption failed"))?;
        self.io.write_all(&hdr)?;
        self.io.write_all(&out)?;
        self.io.flush()?;
        self.tx.counter += 1;
        self.failed = false;
        Ok(())
    }
    pub fn receive(&mut self) -> Result<Vec<u8>> {
        ensure!(!self.failed, "session closed");
        self.failed = true;
        let nonce = self.rx.nonce()?;
        let mut hdr = [0; 4];
        self.io.read_exact(&mut hdr)?;
        let n = u32::from_le_bytes(hdr) as usize;
        ensure!(
            (16..=RECORD_LIMIT + 16).contains(&n),
            "invalid encrypted length"
        );
        let mut b = vec![0; n];
        self.io.read_exact(&mut b)?;
        let aad = [&self.binding[..], &hdr].concat();
        let data = self
            .rx
            .cipher
            .decrypt(&nonce, Payload { msg: &b, aad: &aad })
            .map_err(|_| anyhow!("record authentication failed"))?;
        self.rx.counter += 1;
        self.failed = false;
        Ok(data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn duplicate_records_fail_and_close_the_session() {
        let make = |data, initiator| {
            Session::derive(
                Cursor::new(data),
                &[1; 32],
                &[2; 32],
                b"transcript",
                initiator,
            )
            .unwrap()
        };
        let mut sender = make(vec![], true);
        sender.send(b"payload").unwrap();
        let record = sender.io.into_inner();
        let mut peer = make([record.as_slice(), record.as_slice()].concat(), false);
        assert_eq!(peer.receive().unwrap(), b"payload");
        assert!(peer.receive().is_err());
        assert!(peer.send(b"closed").is_err());
        let mut reflected = make(record, true);
        assert!(reflected.receive().is_err());
    }
}

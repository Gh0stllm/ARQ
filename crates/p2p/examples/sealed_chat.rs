//! One process per request. Public encapsulation key out, ciphertext in,
//! one decrypted message to the local model, one encrypted response out.
use anyhow::{Result, ensure};
use chacha20poly1305::{
    ChaCha20Poly1305, KeyInit, Nonce,
    aead::{Aead, Payload},
};
use hkdf::Hkdf;
use ml_kem::{Decapsulate, Kem, KeyExport, MlKem1024, ml_kem_1024::Ciphertext};
use sha3::{Digest, Sha3_256};
use std::io::{Read, Write};
use zeroize::Zeroizing;

fn run() -> Result<()> {
    let model = std::env::args().nth(1).unwrap_or_default();
    ensure!(matches!(model.as_str(), "qwen" | "gemma" | "phi"));
    let (dk, ek) = MlKem1024::generate_keypair();
    let pk = ek.to_bytes();
    let mut output = std::io::stdout().lock();
    let mut input = std::io::stdin().lock();
    output.write_all(&pk)?;
    output.flush()?;
    let mut ct = [0u8; 1568];
    input.read_exact(&mut ct)?;
    let mut wire = [0u8; 4114];
    input.read_exact(&mut wire)?;
    let ss = Zeroizing::new(dk.decapsulate(&Ciphertext::from(ct)));
    drop(dk);
    let binding = Sha3_256::new()
        .chain_update(b"ARQ_ENCRYPTED_CHAT_V1/")
        .chain_update(model.as_bytes())
        .chain_update(pk)
        .chain_update(ct)
        .finalize();
    let mut keys = Zeroizing::new([0u8; 64]);
    Hkdf::<Sha3_256>::new(Some(&binding), &ss[..])
        .expand(b"request/response", &mut keys[..])
        .map_err(|_| anyhow::anyhow!("kdf"))?;
    drop(ss);
    // The two halves are independent keys. Each key protects exactly one frame.
    let nonce = Nonce::default();
    let body = Zeroizing::new(
        ChaCha20Poly1305::new_from_slice(&keys[..32])
            .unwrap()
            .decrypt(
                &nonce,
                Payload {
                    msg: &wire,
                    aad: &binding,
                },
            )
            .map_err(|_| anyhow::anyhow!("invalid"))?,
    );
    let n = u16::from_be_bytes([body[0], body[1]]) as usize;
    ensure!((1..=4096).contains(&n) && body[n + 2..].iter().all(|b| *b == 0));
    output.write_all(&body[..n + 2])?;
    output.flush()?;
    drop(body);
    let mut reply = Zeroizing::new(vec![0; 8194]);
    input.read_exact(&mut reply[..2])?;
    let len = u16::from_be_bytes([reply[0], reply[1]]) as usize;
    ensure!((1..=8192).contains(&len));
    input.read_exact(&mut reply[2..len + 2])?;
    let sealed = ChaCha20Poly1305::new_from_slice(&keys[32..])
        .unwrap()
        .encrypt(
            &nonce,
            Payload {
                msg: &reply,
                aad: &binding,
            },
        )
        .map_err(|_| anyhow::anyhow!("seal"))?;
    output.write_all(&sealed)?;
    output.flush()?;
    Ok(())
}

fn main() {
    if run().is_err() {
        std::process::exit(1)
    }
}

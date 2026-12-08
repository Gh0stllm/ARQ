use crate::Session;
use anyhow::{Result, anyhow, ensure};
use arq_crypto::{Keys, verify};
use arq_types::{Id, Policy, Scheme, Signatures};
use ml_kem::{
    Decapsulate, Encapsulate, Kem, KeyExport, MlKem768,
    ml_kem_768::{Ciphertext, EncapsulationKey},
};
use std::io::{Read, Write};
use x25519_dalek::{EphemeralSecret, PublicKey};
use zeroize::Zeroizing;

const SUITE: &[u8] = b"ARQ_P2P_V1_ML65_X25519_KEM768_HKDFSHA3_C20P1305";
const CLIENT: &[u8] = b"ARQ_INITIATOR_AUTH_V1";
const SERVER: &[u8] = b"ARQ_RESPONDER_AUTH_V1";
const I_CONFIRM: &[u8] = b"ARQ_INITIATOR_FINISHED_V1";
const R_CONFIRM: &[u8] = b"ARQ_RESPONDER_FINISHED_V1";
fn prefix(chain: Id, a: &Policy, b: &Policy) -> Result<Vec<u8>> {
    ensure!(
        a.scheme() == Scheme::Ml && b.scheme() == Scheme::Ml && a != b,
        "two distinct pinned ML identities required"
    );
    Ok([SUITE, &chain, &a.address(), &b.address()].concat())
}
fn nonce() -> Result<[u8; 32]> {
    let mut n = [0; 32];
    getrandom::fill(&mut n).map_err(|_| anyhow!("entropy unavailable"))?;
    Ok(n)
}
fn read<const N: usize>(stream: &mut impl Read) -> Result<[u8; N]> {
    let mut b = [0; N];
    stream.read_exact(&mut b)?;
    Ok(b)
}
fn send(io: &mut impl Write, parts: &[&[u8]]) -> Result<()> {
    for p in parts {
        io.write_all(p)?
    }
    io.flush()?;
    Ok(())
}
fn read_signature(io: &mut impl Read) -> Result<Signatures> {
    Signatures::new(Scheme::Ml, read::<3309>(io)?.to_vec())
}
pub fn connect<S: Read + Write>(
    mut io: S,
    chain: Id,
    local: &Keys,
    peer: &Policy,
) -> Result<Session<S>> {
    let header = prefix(chain, &local.policy(), peer)?;
    let secret = EphemeralSecret::random();
    let x = PublicKey::from(&secret);
    let n = nonce()?;
    let (dk, ek) = MlKem768::generate_keypair();
    let hello = [
        header.as_slice(),
        &n,
        x.as_bytes(),
        ek.to_bytes().as_slice(),
    ]
    .concat();
    send(&mut io, &[&hello])?;
    let rn = read::<32>(&mut io)?;
    let rx = read::<32>(&mut io)?;
    let ct = read::<1088>(&mut io)?;
    let transcript = [hello.as_slice(), &rn, &rx, &ct].concat();
    verify(peer, &transcript, SERVER, &read_signature(&mut io)?)?;
    let dh = secret.diffie_hellman(&PublicKey::from(rx));
    ensure!(dh.was_contributory(), "noncontributory X25519");
    let kem = Zeroizing::new(dk.decapsulate(&Ciphertext::from(ct)));
    drop(dk);
    let sig = local.sign(&transcript, CLIENT)?;
    send(&mut io, &[sig.parts().0])?;
    let mut session = Session::derive(io, dh.as_bytes(), &kem[..], &transcript, true)?;
    session.send(I_CONFIRM)?;
    ensure!(
        session.receive()? == R_CONFIRM,
        "responder key confirmation failed"
    );
    Ok(session)
}
pub fn accept<S: Read + Write>(
    mut io: S,
    chain: Id,
    local: &Keys,
    peer: &Policy,
) -> Result<Session<S>> {
    let expected = prefix(chain, peer, &local.policy())?;
    let mut header = vec![0; expected.len()];
    io.read_exact(&mut header)?;
    ensure!(header == expected, "peer, chain, or suite mismatch");
    let n = read::<32>(&mut io)?;
    let ix = read::<32>(&mut io)?;
    let ekb = read::<1184>(&mut io)?;
    let ek =
        EncapsulationKey::new(&ekb.into()).map_err(|_| anyhow!("invalid ML-KEM public key"))?;
    let secret = EphemeralSecret::random();
    let x = PublicKey::from(&secret);
    let rn = nonce()?;
    let dh = secret.diffie_hellman(&PublicKey::from(ix));
    ensure!(dh.was_contributory(), "noncontributory X25519");
    let (ct, kem) = ek.encapsulate();
    let kem = Zeroizing::new(kem);
    let transcript = [
        header.as_slice(),
        &n,
        &ix,
        &ekb,
        &rn,
        x.as_bytes(),
        ct.as_slice(),
    ]
    .concat();
    let sig = local.sign(&transcript, SERVER)?;
    send(&mut io, &[&rn, x.as_bytes(), ct.as_slice(), sig.parts().0])?;
    verify(peer, &transcript, CLIENT, &read_signature(&mut io)?)?;
    let mut session = Session::derive(io, dh.as_bytes(), &kem[..], &transcript, false)?;
    ensure!(
        session.receive()? == I_CONFIRM,
        "initiator key confirmation failed"
    );
    session.send(R_CONFIRM)?;
    Ok(session)
}

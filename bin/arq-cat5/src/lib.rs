//! ARQ CAT-5 block-vote helpers (pure, no process access).

use anyhow::{Result, anyhow, ensure};
use fips204::ml_dsa_87::{PrivateKey as MlPrivateKey, PublicKey as MlPublicKey};
use fips204::traits::{SerDes as MlSerDes, Signer as MlSigner, Verifier as MlVerifier};
use fips205::slh_dsa_shake_256s::{PrivateKey as SlhPrivateKey, PublicKey as SlhPublicKey};
use fips205::traits::{SerDes as SlhSerDes, Signer as SlhSigner, Verifier as SlhVerifier};

// ── fixed sizes ──────────────────────────────────────────────────────────────
const ML_DSA_87_SIG_LEN: usize = 4627;
const SLH_DSA_SIG_LEN: usize = 29792;
const ML_DSA_87_SK_LEN: usize = 4896;
const SLH_DSA_SK_LEN: usize = 128;
const ML_DSA_87_PK_LEN: usize = 2592;
const SLH_DSA_PK_LEN: usize = 64;

/// Each seat's public key pair: ML-DSA-87 pubkey (2592 B) || SLH-DSA pubkey (64 B) = 2656 B.
pub const SEAT_PK_LEN: usize = ML_DSA_87_PK_LEN + SLH_DSA_PK_LEN;
const ROSTER_SEATS: usize = 4;

/// Total byte length of a serialised vote (message bytes not included; this is
/// the *signature appendage* that follows the message).
pub const VOTE_SIG_SIZE: usize = ML_DSA_87_SIG_LEN + SLH_DSA_SIG_LEN;

/// Convenience: full wire vote = message + both signatures.
/// Callers may compute `statement.bytes(seat).len() + VOTE_SIG_SIZE`.
pub const VOTE_SIZE: usize = {
    // prefix tag
    let tag = b"ARQ_CAT5_BLOCK_V1".len();
    // chain[32] + roster[32] + height[8] + round[8] + parent[32] + tx[32] + root[32]
    // + gas[8] + success[1] + seat[1]
    let fields = 32 + 32 + 8 + 8 + 32 + 32 + 32 + 8 + 1 + 1;
    tag + fields + VOTE_SIG_SIZE
};

// ── chain / roster constants ──────────────────────────────────────────────────
const MAINNET_CHAIN: [u8; 32] =
    hex_32("72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f");
const PINNED_ROSTER: [u8; 32] =
    hex_32("f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a");

const SIGN_CTX: &[u8] = b"ARQ_CAT5_BLOCK_V1";
const ROSTER_CTX: &[u8] = b"ARQ_CAT5_ROSTER_V1";

// ── compile-time hex decoder (const fn, no alloc) ─────────────────────────────
const fn hex_32(s: &str) -> [u8; 32] {
    let b = s.as_bytes();
    assert!(b.len() == 64, "hex string must be 64 chars");
    let mut out = [0u8; 32];
    let mut i = 0usize;
    while i < 32 {
        out[i] = (nibble(b[i * 2]) << 4) | nibble(b[i * 2 + 1]);
        i += 1;
    }
    out
}

const fn nibble(c: u8) -> u8 {
    match c {
        b'0'..=b'9' => c - b'0',
        b'a'..=b'f' => c - b'a' + 10,
        b'A'..=b'F' => c - b'A' + 10,
        _ => panic!("invalid hex nibble"),
    }
}

// ── domain / context tag ──────────────────────────────────────────────────────
/// Both signature schemes receive the same 17-byte context string so the
/// signed payload is unambiguous and cannot be replayed across algorithms.
fn domain_ctx() -> &'static [u8] {
    SIGN_CTX
}

// ── Statement ────────────────────────────────────────────────────────────────

/// All fields that go into a canonical vote message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Statement {
    pub chain: [u8; 32],
    pub roster: [u8; 32],
    pub parent: [u8; 32],
    pub tx: [u8; 32],
    pub root: [u8; 32],
    pub height: u64,
    pub round: u64,
    pub gas: u64,
    pub success: bool,
}

impl Statement {
    /// Canonical deterministic message bytes that are signed / verified.
    ///
    /// Layout (little-endian integers):
    /// ```text
    /// "ARQ_CAT5_BLOCK_V1"  (17 bytes)
    /// chain[32]
    /// roster[32]
    /// height_u64_le[8]
    /// round_u64_le[8]
    /// parent_state_root[32]
    /// tx_sha3_256[32]
    /// state_root[32]
    /// gas_u64_le[8]
    /// success_u8[1]
    /// seat_u8[1]
    /// ```
    pub fn bytes(&self, seat: u8) -> Vec<u8> {
        let mut v = Vec::with_capacity(VOTE_SIZE - VOTE_SIG_SIZE);
        v.extend_from_slice(SIGN_CTX);
        v.extend_from_slice(&self.chain);
        v.extend_from_slice(&self.roster);
        v.extend_from_slice(&self.height.to_le_bytes());
        v.extend_from_slice(&self.round.to_le_bytes());
        v.extend_from_slice(&self.parent);
        v.extend_from_slice(&self.tx);
        v.extend_from_slice(&self.root);
        v.extend_from_slice(&self.gas.to_le_bytes());
        v.push(self.success as u8);
        v.push(seat);
        v
    }

    // ── internal invariant checks ─────────────────────────────────────────

    fn check_chain_constraints(&self) -> Result<()> {
        ensure!(
            self.chain == MAINNET_CHAIN,
            "chain must be mainnet ({})",
            hex::encode(MAINNET_CHAIN)
        );
        ensure!(self.height >= 4, "height must be >= 4, got {}", self.height);
        ensure!(
            self.roster == PINNED_ROSTER,
            "roster digest must equal pinned value ({})",
            hex::encode(PINNED_ROSTER)
        );
        Ok(())
    }
}

// ── roster digest helper ──────────────────────────────────────────────────────

/// Compute `SHA3-256("ARQ_CAT5_ROSTER_V1" ++ chain32 ++ pk0 ++ pk1 ++ pk2 ++ pk3)`
/// where every `pk_i` is a 2656-byte blob (ML-DSA-87 pubkey || SLH-DSA pubkey).
///
/// Returns the 32-byte digest; callers can compare against [`PINNED_ROSTER`].
pub fn roster_digest(chain: &[u8; 32], seats: &[[u8; SEAT_PK_LEN]; ROSTER_SEATS]) -> [u8; 32] {
    use sha3::{Digest, Sha3_256};
    let mut h = Sha3_256::new();
    h.update(ROSTER_CTX);
    h.update(chain);
    for pk in seats {
        h.update(pk);
    }
    h.finalize().into()
}

// ── sign ─────────────────────────────────────────────────────────────────────

/// Sign a statement as `seat` using a concatenated secret key blob.
///
/// `secret` must be exactly `ML_DSA_87_SK_LEN + SLH_DSA_SK_LEN` = 5024 bytes,
/// laid out as `ml_dsa_87_sk[4896] || slh_dsa_sk[128]`.
///
/// Returns the signed statement followed by both signatures.
pub fn sign(statement: &Statement, seat: u8, secret: &[u8]) -> Result<Vec<u8>> {
    ensure!(seat < 4, "seat index must be < 4, got {}", seat);
    statement.check_chain_constraints()?;
    sign_inner(statement, seat, secret)
}

// A separate entry point for disposable networks with certified roster history.
// Both the production chain and unpinned trial chains are forbidden here.
#[cfg(feature = "hybrid-trial")]
pub fn trial_sign(statement: &Statement, seat: u8, secret: &[u8]) -> Result<Vec<u8>> {
    ensure!(
        MAINNET_CHAIN
            != hex_32(concat!(
                "72fcbbe271667665243fcf28c4c4a15f",
                "cdd38c7ab7255465b7e9a421a28c817f"
            ))
            && statement.chain == MAINNET_CHAIN
            && statement.height > 4
            && seat < 4,
        "trial network only"
    );
    sign_inner(statement, seat, secret)
}

/// Successor signing is separate from the original four-seat entry point.
/// Require the full release-pinned roster and verify the local secret pair.
pub fn sign_successor_vote(
    statement: &Statement,
    seat: u8,
    roster: &[u8],
    secret: &[u8],
) -> Result<Vec<u8>> {
    use sha3::{Digest, Sha3_256};
    const NEXT: [u8; 32] =
        hex_32("8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6");
    ensure!(
        statement.chain == MAINNET_CHAIN
            && statement.height > 4
            && statement.round == 0
            && statement.roster == NEXT
            && seat < 12
            && roster.len() == 12 * SEAT_PK_LEN,
        "invalid successor vote"
    );
    let digest: [u8; 32] = Sha3_256::new()
        .chain_update(ROSTER_CTX)
        .chain_update(statement.chain)
        .chain_update(roster)
        .finalize()
        .into();
    ensure!(digest == NEXT, "wrong successor keys");
    let i = usize::from(seat) * SEAT_PK_LEN;
    let public = &roster[i..i + SEAT_PK_LEN];
    check_local_pair(secret, public)?;
    let raw = sign_inner(statement, seat, secret)?;
    verify_successor_vote(statement, seat, public, &raw)?;
    Ok(raw)
}

fn sign_inner(statement: &Statement, seat: u8, secret: &[u8]) -> Result<Vec<u8>> {
    let mut msg = statement.bytes(seat);
    let pair = sign_pair(&msg, domain_ctx(), secret)?;
    msg.extend(pair);
    Ok(msg)
}

fn sign_pair(msg: &[u8], ctx: &[u8], secret: &[u8]) -> Result<Vec<u8>> {
    let expected_sk_len = ML_DSA_87_SK_LEN + SLH_DSA_SK_LEN;
    ensure!(
        secret.len() == expected_sk_len,
        "secret key must be {} bytes, got {}",
        expected_sk_len,
        secret.len()
    );

    // ── ML-DSA-87 ────────────────────────────────────────────────────────
    let ml_sk_bytes: &[u8; ML_DSA_87_SK_LEN] = secret[..ML_DSA_87_SK_LEN]
        .try_into()
        .map_err(|_| anyhow!("ml_dsa_87 sk slice conversion failed"))?;
    let ml_sk = MlPrivateKey::try_from_bytes(*ml_sk_bytes).map_err(|e| anyhow!("{}", e))?;
    let ml_sig = ml_sk
        .try_sign(msg, ctx)
        .map_err(|e| anyhow!("ml_dsa_87 sign: {}", e))?;

    // ── SLH-DSA-SHAKE-256s ───────────────────────────────────────────────
    let slh_sk_bytes: &[u8; SLH_DSA_SK_LEN] = secret[ML_DSA_87_SK_LEN..]
        .try_into()
        .map_err(|_| anyhow!("slh_dsa sk slice conversion failed"))?;
    let slh_sk = SlhPrivateKey::try_from_bytes(*slh_sk_bytes).map_err(|e| anyhow!("{}", e))?;
    // `true` = randomised; pass `false` for deterministic (spec allows both)
    let slh_sig = slh_sk
        .try_sign(msg, ctx, true)
        .map_err(|e| anyhow!("slh_dsa sign: {}", e))?;

    let mut out = Vec::with_capacity(VOTE_SIG_SIZE);
    out.extend_from_slice(&ml_sig);
    out.extend_from_slice(&slh_sig);
    Ok(out)
}

// ── verify ────────────────────────────────────────────────────────────────────

/// Verify a vote produced by [`sign`].
///
/// `key` must be `ML_DSA_87_PK_LEN + SLH_DSA_PK_LEN` = 2656 bytes
/// (`ml_pk[2592] || slh_pk[64]`).
///
/// The record carries the exact canonical statement and both signatures.
///
/// Both signatures must verify; the function succeeds iff both pass.
/// Verification is performed irrespective of `statement.success`.
pub fn verify(statement: &Statement, seat: u8, key: &[u8], vote: &[u8]) -> Result<()> {
    ensure!(seat < 4, "seat index must be < 4, got {}", seat);
    statement.check_chain_constraints()?;
    verify_inner(statement, seat, key, vote)
}

// A separate entry point for disposable networks with certified roster history.
// Both the production chain and unpinned trial chains are forbidden here.
#[cfg(feature = "hybrid-trial")]
pub fn trial_verify(statement: &Statement, seat: u8, key: &[u8], vote: &[u8]) -> Result<()> {
    ensure!(
        MAINNET_CHAIN
            != hex_32(concat!(
                "72fcbbe271667665243fcf28c4c4a15f",
                "cdd38c7ab7255465b7e9a421a28c817f"
            ))
            && statement.chain == MAINNET_CHAIN
            && statement.height > 4
            && seat < 4,
        "trial network only"
    );
    verify_inner(statement, seat, key, vote)
}

/// Signature primitive for a twelve-seat roster authenticated by the joint
/// handover verifier. The caller selects the key from that verified roster.
pub fn verify_successor_vote(
    statement: &Statement,
    seat: u8,
    key: &[u8],
    vote: &[u8],
) -> Result<()> {
    ensure!(
        statement.chain == MAINNET_CHAIN && statement.height > 4 && seat < 12,
        "bad successor coordinates"
    );
    verify_inner(statement, seat, key, vote)
}

fn verify_inner(statement: &Statement, seat: u8, key: &[u8], vote: &[u8]) -> Result<()> {
    let expected_pk_len = ML_DSA_87_PK_LEN + SLH_DSA_PK_LEN;
    ensure!(
        key.len() == expected_pk_len,
        "public key must be {} bytes, got {}",
        expected_pk_len,
        key.len()
    );
    ensure!(
        vote.len() == VOTE_SIZE,
        "vote signature blob must be {} bytes, got {}",
        VOTE_SIG_SIZE,
        vote.len()
    );

    let msg = statement.bytes(seat);
    let ctx = domain_ctx();

    // ── ML-DSA-87 ────────────────────────────────────────────────────────
    ensure!(vote.starts_with(&msg), "vote statement mismatch");
    verify_pair(key, &msg, ctx, &vote[msg.len()..])
}

/// Compare both local keys with their roster entry before retiring a signer.
pub fn check_local_pair(secret: &[u8], public: &[u8]) -> Result<()> {
    ensure!(
        secret.len() == ML_DSA_87_SK_LEN + SLH_DSA_SK_LEN && public.len() == SEAT_PK_LEN,
        "invalid local key lengths"
    );
    let (a, b) = secret.split_at(ML_DSA_87_SK_LEN);
    let ml = MlPrivateKey::try_from_bytes(a.try_into()?).map_err(|e| anyhow!("{}", e))?;
    let slh = SlhPrivateKey::try_from_bytes(b.try_into()?).map_err(|e| anyhow!("{}", e))?;
    ensure!(
        ml.get_public_key().into_bytes() == public[..ML_DSA_87_PK_LEN]
            && slh.get_public_key().into_bytes() == public[ML_DSA_87_PK_LEN..],
        "wrong local Category 5 keys"
    );
    Ok(())
}

/// Sign only the fixed-width, role-specific roster handoff format.
pub fn sign_handoff_pair(message: &[u8], secret: &[u8]) -> Result<Vec<u8>> {
    const DOMAIN: &[u8] = b"ARQ_ROSTER_HANDOFF_V1";
    let n = DOMAIN.len() + 32 + 8 + 32 + 2 * (64 + 2);
    ensure!(
        message.len() == n + 2 && message.starts_with(DOMAIN),
        "invalid handoff"
    );
    ensure!(
        matches!((message[n], message[n + 1]), (0, 0..=3) | (1, 0..=11)),
        "invalid handoff role"
    );
    sign_pair(message, DOMAIN, secret)
}

/// Additional signatures on the joint roster handoff. Never signs or accepts
/// a block vote under this context.
pub fn verify_handoff_pair(key: &[u8], message: &[u8], signature: &[u8]) -> Result<()> {
    const DOMAIN: &[u8] = b"ARQ_ROSTER_HANDOFF_V1";
    ensure!(message.starts_with(DOMAIN), "incorrect handoff context");
    verify_pair(key, message, DOMAIN, signature)
}

fn verify_pair(key: &[u8], msg: &[u8], ctx: &[u8], vote: &[u8]) -> Result<()> {
    ensure!(
        key.len() == SEAT_PK_LEN && vote.len() == VOTE_SIG_SIZE,
        "incorrect signature or public key size"
    );
    let ml_pk_bytes: &[u8; ML_DSA_87_PK_LEN] = key[..ML_DSA_87_PK_LEN]
        .try_into()
        .map_err(|_| anyhow!("ml_dsa_87 pk slice conversion failed"))?;
    let ml_pk = MlPublicKey::try_from_bytes(*ml_pk_bytes).map_err(|e| anyhow!("{}", e))?;

    let ml_sig_bytes: &[u8; ML_DSA_87_SIG_LEN] = vote[..ML_DSA_87_SIG_LEN]
        .try_into()
        .map_err(|_| anyhow!("ml_dsa_87 sig slice conversion failed"))?;

    ensure!(
        ml_pk.verify(msg, ml_sig_bytes, ctx),
        "ML-DSA-87 signature verification failed"
    );

    // ── SLH-DSA-SHAKE-256s ───────────────────────────────────────────────
    let slh_pk_bytes: &[u8; SLH_DSA_PK_LEN] = key[ML_DSA_87_PK_LEN..]
        .try_into()
        .map_err(|_| anyhow!("slh_dsa pk slice conversion failed"))?;
    let slh_pk = SlhPublicKey::try_from_bytes(*slh_pk_bytes).map_err(|e| anyhow!("{}", e))?;

    let slh_sig_bytes: &[u8; SLH_DSA_SIG_LEN] = vote
        [ML_DSA_87_SIG_LEN..ML_DSA_87_SIG_LEN + SLH_DSA_SIG_LEN]
        .try_into()
        .map_err(|_| anyhow!("slh_dsa sig slice conversion failed"))?;

    ensure!(
        slh_pk.verify(msg, slh_sig_bytes, ctx),
        "SLH-DSA-SHAKE-256s signature verification failed"
    );

    Ok(())
}

// ── tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn mainnet_statement() -> Statement {
        Statement {
            chain: MAINNET_CHAIN,
            roster: PINNED_ROSTER,
            parent: [1u8; 32],
            tx: [2u8; 32],
            root: [3u8; 32],
            height: 100,
            round: 1,
            gas: 21_000,
            success: true,
        }
    }

    #[test]
    fn message_is_deterministic() {
        let s = mainnet_statement();
        assert_eq!(s.bytes(0), s.bytes(0));
        assert_ne!(s.bytes(0), s.bytes(1));
    }

    #[test]
    fn message_contains_success_flag_regardless_of_value() {
        let mut s = mainnet_statement();
        s.success = false;
        let msg_fail = s.bytes(0);
        s.success = true;
        let msg_ok = s.bytes(0);
        // Both are valid, but they differ (success byte is covered by signature).
        assert_ne!(msg_fail, msg_ok);
        // Both messages are produced without error.
        assert_eq!(msg_fail.len(), msg_ok.len());
    }

    #[test]
    fn wrong_chain_rejected() {
        let mut s = mainnet_statement();
        s.chain = [0u8; 32];
        assert!(s.check_chain_constraints().is_err());
    }

    #[test]
    fn low_height_rejected() {
        let mut s = mainnet_statement();
        s.height = 3;
        assert!(s.check_chain_constraints().is_err());
    }

    #[test]
    fn wrong_roster_rejected() {
        let mut s = mainnet_statement();
        s.roster = [0u8; 32];
        assert!(s.check_chain_constraints().is_err());
    }

    #[test]
    fn seat_bound_enforced_sign() {
        let s = mainnet_statement();
        let dummy_sk = vec![0u8; ML_DSA_87_SK_LEN + SLH_DSA_SK_LEN];
        assert!(sign(&s, 4, &dummy_sk).is_err());
    }

    #[test]
    fn seat_bound_enforced_verify() {
        let s = mainnet_statement();
        let dummy_pk = vec![0u8; ML_DSA_87_PK_LEN + SLH_DSA_PK_LEN];
        let dummy_vote = vec![0u8; VOTE_SIG_SIZE];
        assert!(verify(&s, 4, &dummy_pk, &dummy_vote).is_err());
    }

    #[test]
    fn wrong_key_length_rejected() {
        let s = mainnet_statement();
        let short_pk = vec![0u8; 10];
        let dummy_vote = vec![0u8; VOTE_SIG_SIZE];
        assert!(verify(&s, 0, &short_pk, &dummy_vote).is_err());
    }

    #[test]
    fn wrong_vote_length_rejected() {
        let s = mainnet_statement();
        let dummy_pk = vec![0u8; ML_DSA_87_PK_LEN + SLH_DSA_PK_LEN];
        let short_vote = vec![0u8; 10];
        assert!(verify(&s, 0, &dummy_pk, &short_vote).is_err());
    }

    #[test]
    fn roster_digest_is_stable() {
        let seats = [[0xABu8; SEAT_PK_LEN]; ROSTER_SEATS];
        let d1 = roster_digest(&MAINNET_CHAIN, &seats);
        let d2 = roster_digest(&MAINNET_CHAIN, &seats);
        assert_eq!(d1, d2);
    }
}

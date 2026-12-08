//! Verify the same two quorums the ARQ validator checks before commit.
//! The proof is one canonical V2 commit archive from the validator.
extern crate alloc;
use anyhow::{Result, ensure};
use arq_cat5::{SEAT_PK_LEN, Statement, VOTE_SIG_SIZE, VOTE_SIZE};
use arq_consensus::certificates::{Attestation, Ballot, Committee, Phase};
use arq_types::{Action, Envelope, Id, Policy, Reader, Signatures, hash};
use hex_literal::hex;
const MAGIC: &[u8] = b"ARQ_LOCAL_COMMIT_V2";
const DOMAIN: &[u8] = b"ARQ_CAT5_BLOCK_V1";
pub const CHAIN: Id = hex!("72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f");
const ROSTER: &[u8; 4 * SEAT_PK_LEN] =
    include_bytes!("../../../bin/arq-local-validator/src/mainnet/category5-roster.bin");
const LEGACY_KEYS: &[u8; 4 * 1953] = include_bytes!("voting-roster.bin");
const COMMITTEE_ID: Id = hex!("7baf5dd8f4a7b9cd8489f1d157a13a0589343a01cb5b0adf84208a219de8c19f");
pub const TOKEN: [u8; 20] = hex!("2eb2849cde7957b86d0dfd4b59e450a9f9d15559");

fn parse_statement(vote: &[u8]) -> Result<Statement> {
    let mut r = Reader(vote);
    ensure!(r.take(DOMAIN.len())? == DOMAIN, "wrong vote domain");
    let chain = r.array()?;
    let roster = r.array()?;
    let height = r.u64()?;
    let round = r.u64()?;
    let parent = r.array()?;
    let tx = r.array()?;
    let root = r.array()?;
    let gas = r.u64()?;
    let success = r.byte()?;
    ensure!(chain == CHAIN && success <= 1, "invalid vote");
    Ok(Statement {
        chain,
        roster,
        height,
        round,
        parent,
        tx,
        root,
        gas,
        success: success == 1,
    })
}

pub fn verify_commit(proof: &[u8]) -> Result<(&[u8], Statement)> {
    ensure!(
        proof.len() <= 80_001 + 4 * VOTE_SIZE,
        "oversize commit archive"
    );
    let mut r = Reader(proof);
    ensure!(
        r.take(MAGIC.len())? == MAGIC,
        "missing Category 5 certificate"
    );
    let height = r.u64()?;
    let round = r.u64()?;
    let n = u32::from_le_bytes(r.array()?) as usize;
    ensure!((1..=60_000).contains(&n), "invalid envelope size");
    let wire = r.take(n)?;
    let n = r.byte()?;
    ensure!((3..=4).contains(&n), "missing precommit quorum");
    let mut precommits = Vec::new();
    for _ in 0..n {
        precommits.push(Attestation {
            voter: u16::from_le_bytes(r.array()?),
            signature: Signatures::read(&mut r)?,
        });
    }
    let n = usize::from(r.byte()?);
    ensure!(
        (3..=4).contains(&n) && r.0.len() == n * VOTE_SIZE,
        "invalid Category 5 quorum"
    );
    let statement = parse_statement(&r.0[..VOTE_SIZE])?;
    ensure!(
        statement.height == height && statement.round == round && statement.tx == hash(&[wire]),
        "archive statement mismatch"
    );
    let members = LEGACY_KEYS
        .chunks_exact(1953)
        .map(|key| Ok((Policy::read(&mut Reader(key))?, 1)))
        .collect::<Result<Vec<_>>>()?;
    let committee = Committee::new(members)?;
    ensure!(
        committee.id() == COMMITTEE_ID
            && statement.roster == hash(&[b"ARQ_CAT5_ROSTER_V1", &CHAIN, ROSTER]),
        "unexpected roster"
    );
    let block = hash(&[
        b"ARQ_LOCAL_BLOCK_V1",
        &COMMITTEE_ID,
        &statement.parent,
        &statement.tx,
        &statement.root,
    ]);
    committee.quorum(
        &Ballot {
            chain: CHAIN,
            set: COMMITTEE_ID,
            height,
            round,
            phase: Phase::Precommit,
            block: Some(block),
        },
        &precommits,
    )?;
    let mut seen = 0u8;
    for vote in r.0.chunks_exact(VOTE_SIZE) {
        let seat = vote[VOTE_SIZE - VOTE_SIG_SIZE - 1];
        ensure!(
            seat < 4 && seen & (1 << seat) == 0,
            "duplicate or invalid Category 5 seat"
        );
        seen |= 1 << seat;
        let start = usize::from(seat) * SEAT_PK_LEN;
        arq_cat5::verify(&statement, seat, &ROSTER[start..start + SEAT_PK_LEN], vote)?;
    }
    Ok((wire, statement))
}

pub fn verify_burn(proof: &[u8], escrow: [u8; 20]) -> Result<(Id, [u8; 20], u128)> {
    let (wire, s) = verify_commit(proof)?;
    ensure!(
        s.success && escrow != [0; 20],
        "unsuccessful burn or missing escrow"
    );
    let e = Envelope::decode(wire)?;
    ensure!(e.tx.chain == CHAIN, "unexpected transaction chain");
    match e.tx.action {
        Action::WrappedBurn {
            escrow: source,
            recipient,
            units,
        } if source == escrow && recipient != [0; 20] && units > 0 => Ok((s.tx, recipient, units)),
        _ => anyhow::bail!("no successful burn for this escrow"),
    }
}

#[cfg(target_arch = "wasm32")]
mod contract {
    use super::*;
    use stylus_sdk::{
        alloy_primitives::{Address, B256, Bytes, U256},
        prelude::*,
    };
    sol_storage! { #[entrypoint] pub struct BurnVerifier {} }

    #[public]
    impl BurnVerifier {
        pub fn verify(
            &self,
            proof: Bytes,
            arq_chain: B256,
            return_chain: U256,
            lockbox: Address,
            token: Address,
        ) -> std::result::Result<(B256, Address, u128), Vec<u8>> {
            if self.vm().chain_id() != 4663
                || return_chain != U256::from(4663)
                || arq_chain.0 != CHAIN
                || token.into_array() != TOKEN
                || lockbox != self.vm().msg_sender()
            {
                return Err(vec![]);
            }
            let (id, recipient, units) =
                verify_burn(&proof, lockbox.into_array()).map_err(|_| Vec::new())?;
            Ok((B256::from(id), Address::from(recipient), units))
        }
    }
    // Verification never signs or needs entropy. Refuse all RNG calls if a
    // future change accidentally invokes randomized code in the contract.
    fn no_entropy(_: &mut [u8]) -> std::result::Result<(), getrandom::Error> {
        Err(getrandom::Error::UNSUPPORTED)
    }
    getrandom::register_custom_getrandom!(no_entropy);
}

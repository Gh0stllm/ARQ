//! Read a contiguous sequence after a verified handover. Accept no roster or
//! activation override from the archive or RPC. Never mutate a live database.
use super::*;
use arq_cat5::{Statement, VOTE_SIZE};
use arq_consensus::certificates::{Ballot, DOMAIN as VOTE, Phase};
use arq_state::{Ledger, Receipt};
use arq_types::Reader;

const MAGIC: &[u8] = b"ARQ_LOCAL_COMMIT_V2";
const BODY: usize = 36_000_000;
const SEATS: usize = 12;
const MIN: usize = 8;

impl Successor {
    fn authenticate<'a>(&self, archive: &'a [u8]) -> Result<(&'a [u8], Statement)> {
        let mut r = Reader(archive);
        ensure!(
            r.take(MAGIC.len())? == MAGIC,
            "wrong successor archive version"
        );
        let height = r.u64()?;
        ensure!(
            Some(height) == self.height.checked_add(1),
            "non-sequential height"
        );
        let round = r.u64()?;
        let len = u32::from_le_bytes(r.array()?) as usize;
        ensure!((1..=BODY).contains(&len), "invalid body length");
        let body = r.take(len)?;
        let count = usize::from(r.byte()?);
        ensure!((MIN..=SEATS).contains(&count), "missing legacy quorum");
        let mut signers = BTreeSet::new();
        let mut signatures = Vec::with_capacity(count);
        for _ in 0..count {
            let seat = u16::from_le_bytes(r.array()?);
            ensure!(
                usize::from(seat) < SEATS && signers.insert(seat),
                "invalid precommit seat"
            );
            let sig = Signatures::read(&mut r)?;
            ensure!(sig.scheme() == Scheme::Ml, "wrong precommit scheme");
            signatures.push((seat, sig));
        }
        let paired = usize::from(r.byte()?);
        ensure!(
            (MIN..=SEATS).contains(&paired) && r.0.len() == paired * VOTE_SIZE,
            "bad paired quorum framing"
        );
        // Only the result fields come from the certificate. All are signed
        // and must subsequently match independent execution.
        let msg = &r.0[..203];
        ensure!(msg[201] <= 1, "bad status");
        let statement = Statement {
            chain: self.chain,
            roster: self.roster,
            height,
            round,
            parent: self.root,
            tx: hash(&[body]),
            root: msg[161..193].try_into()?,
            gas: u64::from_le_bytes(msg[193..201].try_into()?),
            success: msg[201] == 1,
        };
        let block = hash(&[
            b"ARQ_LOCAL_BLOCK_V1",
            &self.committee,
            &self.root,
            &statement.tx,
            &statement.root,
        ]);
        let ballot = Ballot {
            chain: self.chain,
            set: self.committee,
            height,
            round,
            phase: Phase::Precommit,
            block: Some(block),
        };
        for (seat, sig) in signatures {
            arq_crypto::verify(
                &self.legacy[usize::from(seat)],
                &ballot.bytes(seat),
                VOTE,
                &sig,
            )?;
        }
        let mut strong = BTreeSet::new();
        for vote in r.0.chunks_exact(VOTE_SIZE) {
            let seat = vote[202];
            ensure!(
                usize::from(seat) < SEATS && strong.insert(u16::from(seat)),
                "invalid Category 5 seat"
            );
            let start = usize::from(seat) * SEAT_PK_LEN;
            arq_cat5::verify_successor_vote(
                &statement,
                seat,
                &self.category[start..start + SEAT_PK_LEN],
                vote,
            )?;
        }
        if body.len() == 3481 && body[114] == 10 {
            ensure!(
                statement.success && strong.intersection(&signers).count() >= MIN,
                "missing paired burn signers"
            );
        }
        Ok((body, statement))
    }

    /// The caller owns an isolated copy. Discard it on any error.
    pub fn replay(
        &mut self,
        ledger: &mut Ledger,
        archive: &[u8],
        execute: impl FnOnce(&mut Ledger, &[u8]) -> Result<Receipt>,
    ) -> Result<()> {
        ensure!(
            (ledger.chain(), ledger.height(), ledger.root())
                == (self.chain, self.height, self.root),
            "checkpoint drift"
        );
        let (body, s) = self.authenticate(archive)?;
        let receipt = execute(ledger, body)?;
        ensure!(
            receipt.height == s.height
                && receipt.tx_id == s.tx
                && receipt.root == s.root
                && receipt.gas == s.gas
                && receipt.success == s.success
                && ledger.chain() == s.chain
                && ledger.height() == s.height
                && ledger.root() == s.root,
            "execution disagrees with certificate"
        );
        self.root = s.root;
        self.height = s.height;
        Ok(())
    }
}

#[cfg(feature = "model-archive")]
impl Successor {
    /// Fixed public checkpoints authenticated from the 79,125 handover.
    /// Recheck both quorums on this seat's own certificate. The handover,
    /// committee, key journal boundary and all later replay checks stay intact.
    pub fn resume_archive(&mut self, ledger: &Ledger, cert: &[u8]) -> Result<()> {
        let (root, previous) = match ledger.height() {
            86997 => ("a532c8d7f10adf09d747ac7cb4afa696f1ae6da708f984a49b409958fbd5819b",
                      "2dbe037751f430b1ab0a7bc0a851c9a72287da805689e9e604f14b357926fb2b"),
            90411 => ("f60effdd97d278fb2134078a5219e5e6b8deefafb0098f13ed5baf18c36ac2d2",
                      "5f48a96c6d03cf220296f83fa4ca2d27dd31fda68b9d98eea7f2c70df12224d8"),
            92925 => ("56339adceb7c0ef4326db9449480d383c4c5a74b7c7a7e5b15c6bc526297bf79",
                      "777ef10da874fce814f7177e2fe80f752855e66af3ea63d6fce11540d2ed45e3"),
            _ => anyhow::bail!("unknown archive checkpoint"),
        };
        ensure!(
            self.height == 79124 && self.boundary.is_some() && hex::encode(self.chain) == CHAIN
                && ledger.chain() == self.chain
                && hex::encode(ledger.root()) == root,
            "wrong archive checkpoint"
        );
        // Authenticate with the hardcoded previous root. Restore the cursor
        // even on failure so no caller can advance using a rejected record.
        let old = (self.height, self.root);
        let mut parent = [0; 32];
        hex::decode_to_slice(previous, &mut parent)?;
        self.height = ledger.height() - 1;
        self.root = parent;
        let result = self.authenticate(cert);
        (self.height, self.root) = old;
        let (_, s) = result?;
        ensure!(s.height == ledger.height() && s.root == ledger.root() && s.success,
                "unauthenticated archive checkpoint");
        self.height = s.height;
        self.root = s.root;
        Ok(())
    }
}

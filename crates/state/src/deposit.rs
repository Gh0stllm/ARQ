//! One proved Robinhood deposit for the GH0ST pilot. The escrow is selected
//! at build time after its deployment has been checked, never by a proposal.
use super::*;
use std::{
    path::{Path, PathBuf},
    process::Command,
};

pub const TAG: &[u8] = b"ARQ_GH0ST_DEPOSIT_V1";
const MAINNET: &str = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f";
pub const RECEIVER: &str = "609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73";
const DESTINATION: &str = "8d6b11cfdf079e27c17e05cb7ea81235887691c6";

pub const FAST_ESCROW:[u8;20] = [0xda,0x36,0x9b,0x5a,0x21,0x09,0x44,0x1e,0x9d,0x74,0xd9,0xe9,0x09,0xc6,0x5d,0x0a,0x66,0x1e,0xe6,0x09];
pub struct VerifiedDeposit {
    fast: Option<(Id,u128)>,
    id: Id,
    body_hash: Id,
    escrow: [u8; 20],
}

fn fixed<const N: usize>(s: &str) -> Result<[u8; N]> {
    let mut out = [0; N];
    hex::decode_to_slice(s, &mut out)?;
    Ok(out)
}

impl VerifiedDeposit {
    pub fn verify(body: &[u8], proofs: &Path) -> Result<Self> {
        let suffix=body.strip_prefix(TAG).context("invalid deposit tag")?;
        let (digest,fast,escrow)=if suffix.len()==81 && suffix[0]==2 {
            let receiver:Id=suffix[1..33].try_into()?;
            let units=u128::from_le_bytes(suffix[33..49].try_into()?);
            (&suffix[49..], Some((receiver,units)), FAST_ESCROW)
        } else {
            ensure!(suffix.len()==32,"invalid legacy proof digest");
            let address=option_env!("ARQ_RH_PILOT_ESCROW").context("pilot escrow missing")?;
            (suffix,None,fixed(address.strip_prefix("0x").context("expected Robinhood address")?)?)
        };
        let digest = hex::encode(digest);
        let script = PathBuf::from(
            std::env::var_os("ARQ_FINALITY_DIR")
                .unwrap_or_else(|| "/opt/arq-chain/bridge/finality".into()),
        )
        .join("admit.mjs");
        let node = script.parent().context("missing verifier directory")?.join("node");
        let run = Command::new(node)
            .arg(script)
            .arg(proofs.join(format!("{digest}.json")))
            .arg(digest)
            .arg(format!("0x{}", hex::encode(escrow)))
            .output()
            .context("could not run offline finality verifier")?;
        ensure!(
            run.status.success(),
            "deposit proof failed offline verification"
        );
        let output=std::str::from_utf8(&run.stdout)?;
        let id=if let Some((receiver,units))=fast {
            let fields:Vec<_>=output.split_whitespace().collect();
            ensure!(fields.len()==3 && fixed::<32>(fields[1])?==receiver && fields[2].parse::<u128>()?==units,"deposit fields differ from receipt");
            fixed(fields[0])?
        } else {fixed(output)?};
        ensure!(id != [0; 32], "empty deposit ID");
        Ok(Self {
            fast,
            id,
            body_hash: hash(&[body]),
            escrow,
        })
    }
}

impl Ledger {
    pub fn admit_deposit(&mut self, proof: &VerifiedDeposit) -> Result<Receipt> {
        ensure!(
            self.chain == fixed(MAINNET)? && self.height >= 4,
            "requires ARQ mainnet Category 5"
        );
        if let Some((receiver,units))=proof.fast {
            ensure!(self.wrapped.is_some() && proof.escrow==FAST_ESCROW,"requires historical pilot");
            ensure!(self.accounts.get(&receiver).is_none_or(|a|a.contract.is_none()),"contract receiver");
            let next=self.height.checked_add(1).context("height overflow")?;
            let mut fast=self.fast.clone().unwrap_or_else(wrapped::FastReserve::new);
            fast.credit(proof.id,receiver,units)?;
            self.fast=Some(fast);self.height=next;
            return Ok(Receipt{height:next,tx_id:proof.body_hash,gas:0,success:true,root:self.root(),output:vec![],events:vec![],deployed:None});
        }
        ensure!(self.wrapped.is_none(), "pilot deposit already credited");
        let receiver = fixed(RECEIVER)?;
        ensure!(
            self.accounts
                .get(&receiver)
                .is_some_and(|a| a.contract.is_none()),
            "invalid operating wallet"
        );
        let next = self.height.checked_add(1).context("height exhausted")?;
        let wrapped =
            wrapped::Wrapped::pilot(proof.escrow, fixed(DESTINATION)?, proof.id, receiver);
        self.wrapped = Some(wrapped);
        self.height = next;
        Ok(Receipt {
            height: next,
            tx_id: proof.body_hash,
            gas: 0,
            success: true,
            root: self.root(),
            output: vec![],
            events: vec![],
            deployed: None,
        })
    }
    pub fn wrapped_escrow(&self) -> Option<[u8; 20]> {
        self.fast.as_ref().map(|f|f.asset.escrow()).or_else(||self.wrapped.as_ref().map(|w|w.escrow()))
    }
    pub fn wrapped_balance(&self, address: &Id) -> u128 {
        self.fast.as_ref().map_or_else(||self.wrapped.as_ref().map_or(0,|w|w.balance(address)),|f|f.asset.balance(address))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn four_replicas_keep_one_credit_after_restart() -> Result<()> {
        let receiver: Id = fixed(RECEIVER)?;
        let mut genesis = Ledger::genesis([0; 32], &[(receiver, 42)])?;
        genesis.chain = fixed(MAINNET)?;
        let base = std::env::temp_dir().join(format!("arq-import-restart-{}", std::process::id()));
        fs::create_dir(&base)?;
        // Only the state transition is under test. A finalized live deposit
        // does not exist yet; the Ethereum and receipt verifier tests run separately.
        let credit = VerifiedDeposit {
            fast:None,
            id: [1; 32],
            body_hash: [2; 32],
            escrow: [3; 20],
        };
        let mut roots = vec![];
        for seat in 0..4 {
            let dir = base.join(seat.to_string());
            let store = disk::Store::open(&dir)?;
            store.init(&genesis)?;
            assert!(store.commit_deposit(&credit).is_err());
            for _ in 0..4 {
                let body = store.load()?.empty_body()?;
                store.commit_empty(&body)?;
            }
            let receipt = store.commit_deposit(&credit)?;
            drop(store);
            let store = disk::Store::open(&dir)?;
            let restarted = store.load()?;
            assert_eq!(restarted.height(), 5);
            assert_eq!(restarted.root(), receipt.root);
            assert_eq!(restarted.wrapped_balance(&receiver), 1_000_000_000_000_000);
            assert_eq!(restarted.account(&receiver).unwrap().balance, 42);
            assert!(store.commit_deposit(&credit).is_err());
            assert_eq!(store.load()?.root(), restarted.root());
            let fast=VerifiedDeposit{fast:Some((receiver,1_000_005_981)),id:[3;32],body_hash:[4;32],escrow:FAST_ESCROW};
            let receipt=store.commit_deposit(&fast)?;
            let restored=store.load()?;
            assert_eq!(restored.root(),receipt.root);
            assert_eq!(restored.wrapped_escrow(),Some(FAST_ESCROW));
            assert_eq!(restored.wrapped_balance(&receiver),1_000_005_981);
            assert_eq!(restored.wrapped.as_ref().unwrap().balance(&receiver),1_000_000_000_000_000);
            assert!(store.commit_deposit(&fast).is_err());
            let second=VerifiedDeposit{id:[5;32],body_hash:[6;32],..fast};
            store.commit_deposit(&second)?;
            let restored=store.load()?;
            assert_eq!(restored.wrapped_balance(&receiver),2_000_011_962);
            roots.push(store.commit_empty(&restored.empty_body()?)?.root);
        }
        assert!(roots.windows(2).all(|r| r[0] == r[1]));
        fs::remove_dir_all(&base)?;
        Ok(())
    }
}

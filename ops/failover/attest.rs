// Included only in the private rehearsal build. Never accepts a message to sign.
// Check both certificates against local finality before deriving EIP-712 data.
use super::*;
use k256::ecdsa::SigningKey;
use sha3::{Digest, Keccak256};
const BOX: &str = "e78a0f7e598cc8b0bb87894b0f60dd2a88d6a8ab";
const VERIFIER: &str = "cc5f0a600fd9dc5dd8964581607e5cc0d22c5a78";
const TOKEN: &str = "2eb2849cde7957b86d0dfd4b59e450a9f9d15559";
fn keccak(parts: &[&[u8]]) -> Id {
    let mut k = Keccak256::new();
    for part in parts {
        k.update(part);
    }
    k.finalize().into()
}
fn word(n: u128) -> Id {
    let mut b = [0; 32];
    b[16..].copy_from_slice(&n.to_be_bytes());
    b
}
fn address(a: &[u8]) -> Id {
    let mut b = [0; 32];
    b[12..].copy_from_slice(a);
    b
}
fn sign(sk: &SigningKey, domain: Id, body: Id) -> Result<String> {
    let digest = keccak(&[b"\x19\x01", &domain, &body]);
    let (sig, v) = sk
        .sign_prehash_recoverable(&digest)
        .map_err(|_| anyhow::anyhow!("signing failed"))?;
    ensure!(v.to_byte() < 2, "invalid parity");
    Ok(format!(
        "0x{}{:02x}",
        hex::encode(sig.to_bytes()),
        27 + v.to_byte()
    ))
}
pub fn attest(me: usize, expiry: u64) -> Result<()> {
    ensure!(me < N && N == 12, "wrong roster length");
    let dir = Path::new(".").join(format!("val-{me}"));
    let ledger = Store::read_snapshot(&dir.join("db"))?;
    let chain = ledger.chain();
    let h = ledger.height();
    ensure!(
        hex::encode(chain) != "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f"
            && category5::required(chain, h)
            && matches!(h, 7 | 11 | 15),
        "trial only"
    );
    let now = std::time::UNIX_EPOCH.elapsed()?.as_secs();
    ensure!(expiry > now && expiry <= now + 300, "expiry");
    let raw = fs::read(dir.join("blocks").join(h.to_string()))?;
    let mut r = Reader(&raw);
    ensure!(
        r.take(19)? == b"ARQ_LOCAL_COMMIT_V2" && r.u64()? == h,
        "archive"
    );
    let round = r.u64()?;
    let body = r.blob(3481)?;
    ensure!(body.len() == 3481 && body[171] == 1, "unsupported envelope");
    let e = Envelope::decode(&body)?;
    ensure!(e.tx.chain == chain, "wrong chain");
    let arq_types::Action::WrappedBurn {
        escrow,
        recipient,
        units,
    } = e.tx.action
    else {
        bail!("burn required")
    };
    ensure!(
        hex::encode(escrow) == BOX
            && recipient != [0; 20]
            && recipient != escrow
            && (1..=1_000_000_000).contains(&units),
        "invalid route"
    );
    let (_, voters) = roster(Path::new("."))?;
    let c = Committee::new(voters.into_iter().map(|p| (p, 1)).collect())?;
    let n = r.byte()?;
    ensure!((8..=12).contains(&n), "precommits");
    let mut votes = Vec::new();
    for _ in 0..n {
        votes.push(Attestation {
            voter: u16::from_le_bytes(r.array()?),
            signature: Signatures::read(&mut r)?,
        });
    }
    let n = r.byte()?;
    ensure!((8..=12).contains(&n), "Category 5");
    let mut strong = Vec::new();
    for _ in 0..n {
        strong.push(r.take(arq_cat5::VOTE_SIZE)?.to_vec());
    }
    r.finish()?;
    let parent: Id = strong[0][97..129].try_into()?;
    let tx = hash(&[&body]);
    let root = ledger.root();
    let result = arq_state::Receipt {
        tx_id: tx,
        height: h,
        gas: 5981,
        root,
        success: true,
        events: vec![],
        output: vec![],
        deployed: None,
    };
    let auth = category5::Authority::default();
    let statement = auth.statement(chain, round, parent, &result)?;
    auth.verify_set(&statement, &strong)?;
    c.quorum(
        &Ballot {
            chain,
            set: c.id(),
            height: h,
            round,
            phase: Phase::Precommit,
            block: Some(archive::block_id(&c, parent, &result)),
        },
        &votes,
    )?;
    ensure!(
        votes
            .iter()
            .filter(|v| strong.iter().any(|s| u16::from(s[202]) == v.voter))
            .count()
            >= 8,
        "unpaired"
    );
    let pin = dir.join("trial-activation-parent");
    if h == 7 && !pin.exists() {
        let mut f = File::create_new(&pin)?;
        std::io::Write::write_all(&mut f, &parent)?;
        f.sync_all()?;
        File::open(&dir)?.sync_all()?;
    }
    let anchor: Id = fs::read(pin)?.as_slice().try_into()?;
    ensure!(h != 7 || anchor == parent, "activation conflict");
    let domain = keccak(&[
        &keccak(&[
            b"EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)",
        ]),
        &keccak(&[b"GH0ST instant"]),
        &keccak(&[b"1"]),
        &word(4663),
        &address(&hex::decode(VERIFIER)?),
    ]);
    let roster = keccak(&[&chain, &c.id(), &statement.roster]);
    let epoch = keccak(&[&chain, &c.id(), &statement.roster, &word(7), &anchor]);
    let digest=keccak(&[&keccak(&[b"Withdrawal(bytes32 arq,address box,address token,bytes32 epoch,uint64 generation,uint64 height,bytes32 root,bytes32 burnId,address recipient,uint128 units,uint64 expiry)"]),
        &chain,&address(&escrow),&address(&hex::decode(TOKEN)?),&epoch,&word(2),&word(h.into()),&root,&tx,&address(&recipient),&word(units),&word(expiry.into())]);
    let secret = Zeroizing::new(fs::read("trial-bridge.key")?);
    let sk =
        SigningKey::from_slice(&secret).map_err(|_| anyhow::anyhow!("bridge key unavailable"))?;
    let public = sk.verifying_key().to_encoded_point(false);
    let a = keccak(&[&public.as_bytes()[1..]]);
    let binding = if h == 7 {
        sign(&sk,domain,keccak(&[&keccak(&[b"Handover(address box,bytes32 roster,uint64 first,bytes32 parent,bytes32 epoch)"]),
            &address(&escrow),&roster,&word(7),&anchor,&epoch]))?
    } else {
        String::from("-")
    };
    println!(
        "0x{} {} {}",
        hex::encode(&a[12..]),
        sign(&sk, domain, digest)?,
        binding
    );
    Ok(())
}

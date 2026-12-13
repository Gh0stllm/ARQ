//! Trial verifier interface. No real-world identity data is accepted here.
//! A verifier must assign the same random identifier to every key set under
//! common control. An ID is meaningful only within this chain and issuer.
use super::*;
const APPLY: &[u8] = b"ARQ_ENROLL_APPLICATION_V1";
#[cfg(not(feature = "random-committee"))]
const ISSUE: &[u8] = b"ARQ_OPERATOR_LICENSE_V1";
#[cfg(not(feature = "random-committee"))]
const VALIDITY: u64 = 64;

#[cfg(not(feature = "random-committee"))]
pub(super) struct Operators {
    issuer: Vec<u8>,
    active: [Id; N],
    nominated: Option<Id>,
}

#[cfg(not(feature = "random-committee"))]
impl Operators {
    pub fn bootstrap(chain: Id) -> Result<Self> {
        let issuer =
            hex::decode(option_env!("ARQ_TRIAL_ISSUER").context("no pinned trial issuer")?)?;
        ensure!(issuer.len() == SEAT_PK_LEN, "wrong trial issuer");
        // Synthetic founders for the disposable fixture only. A production
        // migration would need independently verified IDs for ALL founders.
        let active = std::array::from_fn(|i| hash(&[b"ARQ_FIXTURE_OPERATOR", &chain, &[i as u8]]));
        ensure!(
            active.iter().collect::<BTreeSet<_>>().len() == N,
            "duplicate founder"
        );
        Ok(Self {
            issuer,
            active,
            nominated: None,
        })
    }
    pub fn commitment(&self) -> Id {
        hash(&[ISSUE, &self.issuer, &self.active.concat()])
    }
    pub fn clear(&mut self) {
        self.nominated = None
    }
    pub fn start(&mut self, chain: Id, h: u64, id: Id, raw: &[u8]) -> Result<()> {
        let op = self.verify(chain, h, id, raw)?;
        ensure!(!self.active.contains(&op), "operator already seated");
        self.nominated = Some(op);
        Ok(())
    }
    pub fn activate(&mut self, seat: usize) -> Result<()> {
        let op = self.nominated.context("missing approved operator")?;
        ensure!(!self.active.contains(&op), "operator already seated");
        self.active[seat] = op;
        self.clear();
        Ok(())
    }
    // A single-use application binds all keys. Both signatures cover the
    // validity interval, network, candidate digest and opaque operator ID.
    fn statement(&self, chain: Id, first: u64, id: Id, op: Id) -> Result<Statement> {
        ensure!(op != [0; 32] && first >= 5, "invalid credential fields");
        let last = first
            .checked_add(VALIDITY - 1)
            .context("invalid validity")?;
        Ok(Statement {
            chain,
            roster: hash(&[ISSUE, &self.issuer]),
            height: first,
            round: u64::MAX - 1,
            parent: op,
            tx: id,
            root: hash(&[ISSUE, &chain, &id, &op]),
            gas: last,
            success: false,
        })
    }
    fn verify(&self, chain: Id, h: u64, id: Id, raw: &[u8]) -> Result<Id> {
        let mut r = Reader(raw);
        let op = r.array()?;
        let first = r.u64()?;
        let statement = self.statement(chain, first, id, op)?;
        ensure!(
            first <= h && h.checked_add(3).is_some_and(|end| end <= statement.gas),
            "credential outside window"
        );
        arq_cat5::trial_verify(&statement, 0, &self.issuer, r.take(VOTE_SIZE)?)?;
        r.finish()?;
        Ok(op)
    }
}

fn seed(chain: Id, id: Id, _h: u64) -> Id {
    #[cfg(feature = "random-committee")]
    return hash(&[
        b"ARQ_DRAW_APPLY_V1",
        &chain,
        &draw::epoch(_h).to_le_bytes(),
        &id,
    ]);
    #[cfg(not(feature = "random-committee"))]
    hash(&[APPLY, &chain, &id])
}
pub(super) fn read_application(chain: Id, h: u64, raw: &[u8]) -> Result<Candidate> {
    let mut r = Reader(raw);
    ensure!(
        r.take(APPLY.len())? == APPLY && r.array::<32>()? == chain,
        "wrong application network"
    );
    let c = Candidate::read(&mut r)?;
    ensure!(
        c.ids().into_iter().collect::<BTreeSet<_>>().len() == 5,
        "duplicate key"
    );
    let nonce = r.u64()?;
    let seed = seed(chain, c.id(), h);
    ensure!(
        work(seed, c.wallet.address(), nonce),
        "invalid application work"
    );
    let message = hash(&[APPLY, &seed, &nonce.to_le_bytes()]);
    for key in [&c.wallet, &c.peer, &c.vote] {
        arq_crypto::verify(key, &message, APPLY, &Signatures::read(&mut r)?)?;
    }
    r.finish()?;
    Ok(c)
}

pub(super) fn command(
    args: &[String],
    state: &State,
    dir: &Path,
    chain: Id,
    h: u64,
    path: &Path,
) -> Result<bool> {
    let mode = args[0].as_str();
    if mode == "hybrid-apply" {
        let (c, keys) = applicant(dir)?;
        let seed = seed(chain, c.id(), h);
        let nonce = (0..1_000_000)
            .find(|n| work(seed, c.wallet.address(), *n))
            .context("no work found")?;
        let message = hash(&[APPLY, &seed, &nonce.to_le_bytes()]);
        let mut body = APPLY.to_vec();
        body.extend(chain);
        body.extend(c.bytes());
        body.extend(nonce.to_le_bytes());
        for k in keys {
            k.sign(&message, APPLY)?.encode(&mut body)
        }
        read_application(chain, h, &body)?;
        write_new(path, &body)?;
        println!("candidate={}", hex::encode(c.id()));
        return Ok(true);
    }
    if !matches!(
        mode,
        "hybrid-review" | "hybrid-attest" | "hybrid-credential"
    ) {
        return Ok(false);
    }
    let c = read_application(chain, h, &read(path)?)?;
    ensure!(
        c.ids().iter().all(|id| !state.used.contains(id)),
        "key reuse"
    );
    let id = c.id();
    #[cfg(feature = "random-committee")]
    {
        ensure!(
            mode == "hybrid-review",
            "no credential issuer in randomized trial"
        );
        println!("candidate={}", hex::encode(id));
    }
    #[cfg(not(feature = "random-committee"))]
    {
        let operators = &state.operators;
        let mut extra = String::new();
        if mode == "hybrid-attest" {
            let op: Id = hex::decode(args.get(4).context("expected opaque operator ID")?)?
                .try_into()
                .map_err(|_| anyhow::anyhow!("ID length"))?;
            let first = h.max(5);
            let statement = operators.statement(chain, first, id, op)?;
            let mut sk = Zeroizing::new(vec![]);
            let authority =
                std::env::var_os("ARQ_MOCK_ISSUER_DIR").context("offline mock issuer only")?;
            File::open(Path::new(&authority).join("key.sec"))?
                .take(5025)
                .read_to_end(&mut sk)?;
            let mut permit = op.to_vec();
            permit.extend(first.to_le_bytes());
            permit.extend(arq_cat5::trial_sign(&statement, 0, &sk)?);
            drop(sk);
            operators.verify(chain, first, id, &permit)?;
            write_new(
                Path::new(args.get(5).context("output credential")?),
                &permit,
            )?;
        } else if mode == "hybrid-credential" {
            let raw = read(Path::new(args.get(4).context("credential file")?))?;
            let op = operators.verify(chain, h.max(5), id, &raw)?;
            ensure!(!operators.active.contains(&op), "operator already seated");
            extra = format!(" operator={}", hex::encode(op));
        }
        println!("candidate={}{}", hex::encode(id), extra);
    }
    Ok(true)
}

#[cfg(all(test, not(feature = "random-committee")))]
mod tests {
    use super::*;
    #[test]
    fn operator_collision_at_activation_is_atomic() {
        let mut registry = Operators {
            issuer: vec![],
            active: [[1; 32], [2; 32], [3; 32], [4; 32]],
            nominated: Some([2; 32]),
        };
        let before = registry.active;
        assert!(registry.activate(0).is_err());
        assert_eq!(before, registry.active);
        registry.clear();
        assert!(registry.activate(0).is_err());
        registry.nominated = Some([5; 32]);
        registry.activate(0).unwrap();
        assert_eq!(registry.active[0], [5; 32]);
        assert!(registry.nominated.is_none());
    }
    #[test]
    fn validity_is_bounded_and_includes_the_handoff() {
        let registry = Operators {
            issuer: vec![],
            active: [[0; 32]; 4],
            nominated: None,
        };
        let chain = [1; 32];
        let id = [2; 32];
        let op = [3; 32];
        let permit = [op.as_slice(), &5u64.to_le_bytes()].concat();
        for h in [4, 66, u64::MAX] {
            assert!(
                registry
                    .verify(chain, h, id, &permit)
                    .unwrap_err()
                    .to_string()
                    .contains("outside window")
            );
        }
        assert!(registry.statement(chain, 5, id, [0; 32]).is_err());
        assert!(registry.statement(chain, u64::MAX, id, op).is_err());
    }
}

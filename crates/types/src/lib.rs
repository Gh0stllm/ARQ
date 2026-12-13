use anyhow::{Result, bail, ensure};
use sha3::{Digest, Sha3_256};

pub type Id = [u8; 32];
pub const MAX_CODE: usize = 512 * 1024;
pub const MAX_ARGS: usize = 64 * 1024;
pub const MAX_TX: usize = 640 * 1024;
pub const TX_DOMAIN: &[u8] = b"ARQ_TX_V1";
pub const WGH0ST_GAS_DOMAIN: &[u8] = b"ARQ_TX_WGH0ST_GAS_V1";
pub const ROTATE_DOMAIN: &[u8] = b"ARQ_ROTATE_POP_V1";

pub fn hash(parts: &[&[u8]]) -> Id {
    let mut h = Sha3_256::new();
    for part in parts {
        h.update(part);
    }
    h.finalize().into()
}

pub struct Reader<'a>(pub &'a [u8]);
impl<'a> Reader<'a> {
    pub fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        ensure!(n <= self.0.len(), "truncated encoding");
        let (head, tail) = self.0.split_at(n);
        self.0 = tail;
        Ok(head)
    }
    pub fn array<const N: usize>(&mut self) -> Result<[u8; N]> {
        Ok(self.take(N)?.try_into()?)
    }
    pub fn byte(&mut self) -> Result<u8> {
        Ok(self.array::<1>()?[0])
    }
    pub fn u64(&mut self) -> Result<u64> {
        Ok(u64::from_le_bytes(self.array()?))
    }
    pub fn u128(&mut self) -> Result<u128> {
        Ok(u128::from_le_bytes(self.array()?))
    }
    pub fn blob(&mut self, cap: usize) -> Result<Vec<u8>> {
        let n = u32::from_le_bytes(self.array()?) as usize;
        ensure!(n <= cap, "field exceeds byte limit");
        Ok(self.take(n)?.to_vec())
    }
    pub fn finish(self) -> Result<()> {
        ensure!(self.0.is_empty(), "trailing bytes");
        Ok(())
    }
}
fn blob(out: &mut Vec<u8>, data: &[u8], cap: usize) -> Result<()> {
    ensure!(data.len() <= cap, "field exceeds byte limit");
    out.extend((data.len() as u32).to_le_bytes());
    out.extend(data);
    Ok(())
}

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scheme {
    Ml = 1,
    Slh = 2,
    Both = 3,
}
impl Scheme {
    pub fn parse(b: u8) -> Result<Self> {
        Ok(match b {
            1 => Self::Ml,
            2 => Self::Slh,
            3 => Self::Both,
            _ => bail!("unknown policy tag"),
        })
    }
    pub fn has_ml(self) -> bool {
        self != Self::Slh
    }
    pub fn has_slh(self) -> bool {
        self != Self::Ml
    }
    pub fn size(self, ml: usize, slh: usize) -> usize {
        usize::from(self.has_ml()) * ml + usize::from(self.has_slh()) * slh
    }
}
macro_rules! material {
    ($name:ident,$ml:expr,$slh:expr) => {
        #[derive(Debug, Clone, PartialEq, Eq)]
        pub struct $name {
            scheme: Scheme,
            bytes: Vec<u8>,
        }
        impl $name {
            pub fn new(scheme: Scheme, bytes: Vec<u8>) -> Result<Self> {
                ensure!(
                    bytes.len() == scheme.size($ml, $slh),
                    "invalid cryptographic material length"
                );
                Ok(Self { scheme, bytes })
            }
            pub fn scheme(&self) -> Scheme {
                self.scheme
            }
            pub fn parts(&self) -> (&[u8], &[u8]) {
                self.bytes
                    .split_at(if self.scheme.has_ml() { $ml } else { 0 })
            }
            pub fn encode(&self, out: &mut Vec<u8>) {
                out.push(self.scheme as u8);
                out.extend(&self.bytes)
            }
            pub fn read(r: &mut Reader<'_>) -> Result<Self> {
                let scheme = Scheme::parse(r.byte()?)?;
                Self::new(scheme, r.take(scheme.size($ml, $slh))?.to_vec())
            }
        }
    };
}
material!(Policy, 1952, 48);
material!(Signatures, 3309, 16224);
impl Policy {
    pub fn address(&self) -> Id {
        let mut b = Vec::new();
        self.encode(&mut b);
        hash(&[b"ARQ_ACCOUNT_V1", &b])
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Action {
    Register(Policy),
    Transfer(Id, u128),
    Deploy {
        code: Vec<u8>,
        args: Vec<u8>,
        salt: Id,
    },
    Call {
        contract: Id,
        value: u128,
        args: Vec<u8>,
    },
    Rotate(Policy, Signatures),
    Bond {
        identity: Policy,
        consensus: Policy,
        amount: u128,
        identity_proof: Signatures,
        consensus_proof: Signatures,
    },
    Unbond(u128),
    Evidence(Vec<u8>),
    WrappedRegister {
        escrow: [u8; 20],
        policy: Policy,
    },
    WrappedTransfer {
        escrow: [u8; 20],
        to: Id,
        units: u128,
    },
    WrappedBurn {
        escrow: [u8; 20],
        recipient: [u8; 20],
        units: u128,
    },
}
impl Action {
    fn encode(&self, out: &mut Vec<u8>) -> Result<()> {
        match self {
            Self::Register(p) => {
                out.push(0);
                p.encode(out)
            }
            Self::Transfer(id, n) => {
                out.push(1);
                out.extend(id);
                out.extend(n.to_le_bytes())
            }
            Self::Deploy { code, args, salt } => {
                out.push(2);
                blob(out, code, MAX_CODE)?;
                blob(out, args, MAX_ARGS)?;
                out.extend(salt)
            }
            Self::Call {
                contract,
                value,
                args,
            } => {
                out.push(3);
                out.extend(contract);
                out.extend(value.to_le_bytes());
                blob(out, args, MAX_ARGS)?
            }
            Self::Rotate(p, s) => {
                ensure!(p.scheme() == s.scheme(), "rotation proof scheme");
                out.push(4);
                p.encode(out);
                s.encode(out)
            }
            Self::Bond {
                identity,
                consensus,
                amount,
                identity_proof,
                consensus_proof,
            } => {
                ensure!(
                    identity.scheme() == Scheme::Ml
                        && consensus.scheme() == Scheme::Ml
                        && identity != consensus
                        && identity_proof.scheme() == Scheme::Ml
                        && consensus_proof.scheme() == Scheme::Ml,
                    "invalid validator key or proof scheme"
                );
                out.push(5);
                identity.encode(out);
                consensus.encode(out);
                out.extend(amount.to_le_bytes());
                identity_proof.encode(out);
                consensus_proof.encode(out)
            }
            Self::Unbond(n) => {
                out.push(6);
                out.extend(n.to_le_bytes())
            }
            Self::WrappedRegister { escrow, policy } => {
                out.push(8);
                out.extend(escrow);
                policy.encode(out);
            }
            Self::WrappedTransfer { escrow, to, units } => {
                out.push(9);
                out.extend(escrow);
                out.extend(to);
                out.extend(units.to_le_bytes());
            }
            Self::WrappedBurn {
                escrow,
                recipient,
                units,
            } => {
                out.push(10);
                out.extend(escrow);
                out.extend(recipient);
                out.extend(units.to_le_bytes());
            }
            Self::Evidence(e) => {
                out.push(7);
                blob(out, e, MAX_ARGS)?
            }
        }
        Ok(())
    }
    fn read(r: &mut Reader<'_>) -> Result<Self> {
        Ok(match r.byte()? {
            0 => Self::Register(Policy::read(r)?),
            1 => Self::Transfer(r.array()?, r.u128()?),
            2 => Self::Deploy {
                code: r.blob(MAX_CODE)?,
                args: r.blob(MAX_ARGS)?,
                salt: r.array()?,
            },
            3 => Self::Call {
                contract: r.array()?,
                value: r.u128()?,
                args: r.blob(MAX_ARGS)?,
            },
            4 => Self::Rotate(Policy::read(r)?, Signatures::read(r)?),
            5 => Self::Bond {
                identity: Policy::read(r)?,
                consensus: Policy::read(r)?,
                amount: r.u128()?,
                identity_proof: Signatures::read(r)?,
                consensus_proof: Signatures::read(r)?,
            },
            6 => Self::Unbond(r.u128()?),
            7 => Self::Evidence(r.blob(MAX_ARGS)?),
            8 => Self::WrappedRegister {
                escrow: r.array()?,
                policy: Policy::read(r)?,
            },
            9 => Self::WrappedTransfer {
                escrow: r.array()?,
                to: r.array()?,
                units: r.u128()?,
            },
            10 => Self::WrappedBurn {
                escrow: r.array()?,
                recipient: r.array()?,
                units: r.u128()?,
            },
            _ => bail!("unknown action"),
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Transaction {
    pub chain: Id,
    pub sender: Id,
    pub nonce: u64,
    pub policy_version: u64,
    pub expiry: u64,
    pub gas_limit: u64,
    pub max_fee_per_gas: u128,
    pub action: Action,
}
impl Transaction {
    fn header(&self) -> Vec<u8> {
        let mut b = 1u16.to_le_bytes().to_vec();
        b.extend(self.chain);
        b.extend(self.sender);
        for n in [self.nonce, self.policy_version, self.expiry, self.gas_limit] {
            b.extend(n.to_le_bytes())
        }
        b.extend(self.max_fee_per_gas.to_le_bytes());
        b
    }
    pub fn encode(&self) -> Result<Vec<u8>> {
        let mut b = self.header();
        self.action.encode(&mut b)?;
        Ok(b)
    }
    pub fn signing_input(&self) -> Result<Vec<u8>> {
        Ok([TX_DOMAIN, &self.encode()?].concat())
    }
    pub fn rotation_input(&self, new: &Policy) -> Vec<u8> {
        let mut b = [ROTATE_DOMAIN, &self.header(), &[4]].concat();
        new.encode(&mut b);
        b
    }
    fn read(r: &mut Reader<'_>) -> Result<Self> {
        ensure!(
            u16::from_le_bytes(r.array()?) == 1,
            "unknown transaction version"
        );
        Ok(Self {
            chain: r.array()?,
            sender: r.array()?,
            nonce: r.u64()?,
            policy_version: r.u64()?,
            expiry: r.u64()?,
            gas_limit: r.u64()?,
            max_fee_per_gas: r.u128()?,
            action: Action::read(r)?,
        })
    }
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Envelope {
    pub tx: Transaction,
    pub auth: Signatures,
}
impl Envelope {
    pub fn encode(&self) -> Result<Vec<u8>> {
        let mut b = self.tx.encode()?;
        self.auth.encode(&mut b);
        ensure!(b.len() <= MAX_TX, "oversized transaction");
        Ok(b)
    }
    pub fn decode(b: &[u8]) -> Result<Self> {
        ensure!(b.len() <= MAX_TX, "oversized transaction");
        let mut r = Reader(b);
        let e = Self {
            tx: Transaction::read(&mut r)?,
            auth: Signatures::read(&mut r)?,
        };
        r.finish()?;
        ensure!(e.encode()? == b, "noncanonical envelope");
        Ok(e)
    }
    pub fn id(&self) -> Result<Id> {
        Ok(hash(&[&self.encode()?]))
    }
}

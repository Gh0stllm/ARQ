use anyhow::{Result, anyhow, ensure};
use arq_types::{Policy, Scheme, Signatures};
use fips204::{
    ml_dsa_65 as ml,
    traits::{SerDes as _, Signer as _, Verifier as _},
};
use fips205::{
    slh_dsa_shake_192s as slh,
    traits::{SerDes as _, Signer as _, Verifier as _},
};
use zeroize::Zeroizing;

pub struct Keys {
    ml: Option<ml::PrivateKey>,
    slh: Option<slh::PrivateKey>,
    scheme: Scheme,
}
impl Keys {
    pub fn generate(scheme: Scheme) -> Result<Self> {
        let ml = if scheme.has_ml() {
            Some(ml::try_keygen().map_err(|e| anyhow!(e))?.1)
        } else {
            None
        };
        let slh = if scheme.has_slh() {
            Some(slh::try_keygen().map_err(|e| anyhow!(e))?.1)
        } else {
            None
        };
        Ok(Self { scheme, ml, slh })
    }
    pub fn export(&self) -> Zeroizing<Vec<u8>> {
        let mut b = Zeroizing::new(Vec::with_capacity(
            1 + self.scheme.size(ml::SK_LEN, slh::SK_LEN),
        ));
        b.push(self.scheme as u8);
        if let Some(k) = &self.ml {
            b.extend_from_slice(&*Zeroizing::new(k.clone().into_bytes()));
        }
        if let Some(k) = &self.slh {
            b.extend_from_slice(&*Zeroizing::new(k.clone().into_bytes()));
        }
        b
    }
    pub fn import(b: &[u8]) -> Result<Self> {
        let (&tag, bytes) = b.split_first().ok_or_else(|| anyhow!("empty key file"))?;
        let scheme = Scheme::parse(tag)?;
        ensure!(
            bytes.len() == scheme.size(ml::SK_LEN, slh::SK_LEN),
            "wrong private key length"
        );
        let (a, b) = bytes.split_at(if scheme.has_ml() { ml::SK_LEN } else { 0 });
        let ml = if scheme.has_ml() {
            Some(ml::PrivateKey::try_from_bytes(a.try_into()?).map_err(|e| anyhow!(e))?)
        } else {
            None
        };
        let slh = if scheme.has_slh() {
            Some(slh::PrivateKey::try_from_bytes(b.try_into()?).map_err(|e| anyhow!(e))?)
        } else {
            None
        };
        Ok(Self { scheme, ml, slh })
    }
    pub fn policy(&self) -> Policy {
        let mut b = Vec::new();
        if let Some(k) = &self.ml {
            b.extend(k.get_public_key().into_bytes())
        }
        if let Some(k) = &self.slh {
            b.extend(k.get_public_key().into_bytes())
        }
        Policy::new(self.scheme, b).expect("standard key lengths")
    }
    pub fn sign(&self, message: &[u8], context: &[u8]) -> Result<Signatures> {
        let mut b = Vec::new();
        if let Some(k) = &self.ml {
            b.extend(k.try_sign(message, context).map_err(|e| anyhow!(e))?)
        }
        if let Some(k) = &self.slh {
            b.extend(k.try_sign(message, context, true).map_err(|e| anyhow!(e))?)
        }
        Signatures::new(self.scheme, b)
    }
}
pub fn verify(p: &Policy, message: &[u8], context: &[u8], s: &Signatures) -> Result<()> {
    ensure!(s.scheme() == p.scheme(), "authorization policy mismatch");
    let (a, b) = p.parts();
    let (sa, sb) = s.parts();
    if p.scheme().has_ml() {
        let key = ml::PublicKey::try_from_bytes(a.try_into()?).map_err(|e| anyhow!(e))?;
        ensure!(
            key.verify(message, sa.try_into()?, context),
            "ML-DSA verification failed"
        );
    }
    if p.scheme().has_slh() {
        let key = slh::PublicKey::try_from_bytes(b.try_into()?).map_err(|e| anyhow!(e))?;
        ensure!(
            key.verify(message, sb.try_into()?, context),
            "SLH-DSA verification failed"
        );
    }
    Ok(())
}

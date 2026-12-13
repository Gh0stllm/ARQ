use anyhow::{Context, Result, bail, ensure};
use arq_crypto::Keys;
use arq_types::{Action, Envelope, Id, ROTATE_DOMAIN, Scheme, TX_DOMAIN, Transaction};
use std::{
    fs::{File, OpenOptions},
    io::{Read, Write},
    os::unix::fs::OpenOptionsExt,
};
use zeroize::Zeroizing;

const HELP:&str="Use sign-wgh0st-gas instead of sign to authorize native actions with wGH0ST fees.
arq-wallet keygen ml|slh|both KEYFILE
arq-wallet address KEYFILE
arq-wallet export-policy KEYFILE OUT
arq-wallet sign KEYFILE CHAIN SENDER NONCE VERSION EXPIRY GAS_LIMIT MAX_PRICE OUT register
arq-wallet sign KEYFILE CHAIN SENDER NONCE VERSION EXPIRY GAS_LIMIT MAX_PRICE OUT transfer RECIPIENT AMOUNT
arq-wallet sign KEYFILE CHAIN SENDER NONCE VERSION EXPIRY GAS_LIMIT MAX_PRICE OUT rotate NEW_KEYFILE
arq-wallet sign KEYFILE CHAIN SENDER NONCE VERSION EXPIRY GAS_LIMIT MAX_PRICE OUT deploy WASM SALT_HEX ARGS_HEX
arq-wallet sign KEYFILE CHAIN SENDER NONCE VERSION EXPIRY GAS_LIMIT MAX_PRICE OUT call CONTRACT VALUE ARGS_HEX";
fn id(s: &str) -> Result<Id> {
    let mut a = [0; 32];
    hex::decode_to_slice(s, &mut a)?;
    Ok(a)
}
fn keys(path: &str) -> Result<Keys> {
    let mut b = Zeroizing::new(Vec::with_capacity(4201));
    File::open(path)?.take(4201).read_to_end(&mut b)?;
    Keys::import(&b)
}
fn write_new(path: &str, bytes: &[u8]) -> Result<()> {
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    Ok(())
}
fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let a: Vec<_> = args.iter().map(String::as_str).collect();
    match a.as_slice() {
        ["--help"] | ["-h"] => println!("{HELP}"),
        ["keygen", scheme, path] => {
            let k = Keys::generate(match *scheme {
                "ml" => Scheme::Ml,
                "slh" => Scheme::Slh,
                "both" => Scheme::Both,
                _ => bail!("expected ml, slh or both"),
            })?;
            write_new(path, &k.export())?;
            println!("{}", hex::encode(k.policy().address()))
        }
        ["address", path] => println!("{}", hex::encode(keys(path)?.policy().address())),
        ["export-policy", path, out] => {
            let mut bytes = Vec::new();
            keys(path)?.policy().encode(&mut bytes);
            write_new(out, &bytes)?;
        }
        [
            mode @ ("sign" | "sign-wgh0st-gas"),
            path,
            chain,
            sender,
            nonce,
            version,
            expiry,
            gas,
            price,
            out,
            action @ ..,
        ] => {
            let k = keys(path)?;
            let p = k.policy();
            let mut tx = Transaction {
                chain: id(chain)?,
                sender: id(sender)?,
                nonce: nonce.parse()?,
                policy_version: version.parse()?,
                expiry: expiry.parse()?,
                gas_limit: gas.parse()?,
                max_fee_per_gas: price.parse()?,
                action: Action::Register(p.clone()),
            };
            tx.action = match action {
                ["register"] => {
                    ensure!(tx.sender == p.address(), "registration address mismatch");
                    Action::Register(p)
                }
                ["transfer", to, n] => Action::Transfer(id(to)?, n.parse()?),
                ["deploy", path, salt, args] => {
                    let mut code = Vec::new();
                    File::open(path)?
                        .take(arq_types::MAX_CODE as u64 + 1)
                        .read_to_end(&mut code)?;
                    Action::Deploy {
                        code,
                        salt: id(salt)?,
                        args: hex::decode(args)?,
                    }
                }
                ["call", address, value, args] => Action::Call {
                    contract: id(address)?,
                    value: value.parse()?,
                    args: hex::decode(args)?,
                },
                ["rotate", new_path] => {
                    let new = keys(new_path)?;
                    let to = new.policy();
                    let proof = new.sign(&tx.rotation_input(&to), ROTATE_DOMAIN)?;
                    Action::Rotate(to, proof)
                }
                _ => bail!("{HELP}"),
            };
            let fee_domain = if *mode == "sign-wgh0st-gas" { arq_types::WGH0ST_GAS_DOMAIN } else { TX_DOMAIN };
            let auth = k.sign(&tx.signing_input()?, fee_domain)?;
            let env = Envelope { tx, auth };
            write_new(out, &env.encode()?).context("writing signed transaction")?;
            println!("{}", hex::encode(env.id()?))
        }
        _ => bail!("{HELP}"),
    }
    Ok(())
}

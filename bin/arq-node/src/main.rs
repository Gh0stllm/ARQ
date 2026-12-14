use anyhow::{Context, Result, bail, ensure};
use arq_state::{Ledger, disk::Store};
use arq_types::{Envelope, Id, MAX_TX};
use std::{fs::File, io::Read, path::Path};
const HELP: &str = "Local ledger runner
arq-node init DB NETWORK_HEX ADDRESS AMOUNT [ADDRESS AMOUNT ...]
arq-node status DB
arq-node fee-asset CHAIN HEIGHT
arq-node account DB ADDRESS
arq-node wrapped-balance DB ADDRESS
arq-node slot DB CONTRACT KEY
arq-node submit DB SIGNED_TX";
fn id(s: &str) -> Result<Id> {
    let mut a = [0; 32];
    hex::decode_to_slice(s, &mut a)?;
    Ok(a)
}
fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let a: Vec<_> = args.iter().map(String::as_str).collect();
    match a.as_slice() {
        ["--help"] | ["-h"] => println!("{HELP}"),
        ["init", dir, network, pairs @ ..] => {
            ensure!(
                !pairs.is_empty() && pairs.len() % 2 == 0,
                "expected address/amount pairs"
            );
            let allocations = pairs
                .as_chunks::<2>()
                .0
                .iter()
                .map(|pair| Ok((id(pair[0])?, pair[1].parse()?)))
                .collect::<Result<Vec<_>>>()?;
            let l = Ledger::genesis(id(network)?, &allocations)?;
            Store::open(Path::new(dir))?.init(&l)?;
            println!("{}", hex::encode(l.chain()));
        }
        ["fee-asset", chain, height] => {
            let wrapped = arq_state::uses_wrapped_gas(id(chain)?, height.parse()?);
            println!("{}", if wrapped { "wGH0ST" } else { "ARQ" });
        }
        ["status", dir] => {
            let l = Store::read_snapshot(Path::new(dir))?;
            println!(
                "chain={} height={} root={} fees={}",
                hex::encode(l.chain()),
                l.height(),
                hex::encode(l.root()),
                l.fees()
            );
        }
        ["account", dir, address] => {
            let l = Store::read_snapshot(Path::new(dir))?;
            let a = l.account(&id(address)?).context("unknown account")?;
            println!(
                "balance={} nonce={} version={} policy={:?}",
                a.balance,
                a.nonce,
                a.version,
                a.policy.as_ref().map(|p| p.scheme())
            );
        }
        ["wrapped-balance",dir,address] => {
            let ledger = Store::read_snapshot(Path::new(dir))?;
            println!("instant_balance={} instant_escrow={} wrapped_balance={} wrapped_escrow={}",ledger.instant_balance(&id(address)?),ledger.instant_escrow().map(hex::encode).unwrap_or_default(),ledger.wrapped_balance(&id(address)?),ledger.wrapped_escrow().map(hex::encode).unwrap_or_default());
        }
        ["slot", dir, address, key] => {
            let l = Store::read_snapshot(Path::new(dir))?;
            let c = l
                .account(&id(address)?)
                .and_then(|a| a.contract.as_ref())
                .context("unknown contract")?;
            println!(
                "{}",
                hex::encode(c.slots.get(&id(key)?).copied().unwrap_or_default())
            );
        }
        ["submit", dir, path] => {
            let mut b = Vec::new();
            File::open(path)?
                .take(MAX_TX as u64 + 1)
                .read_to_end(&mut b)?;
            let e = Envelope::decode(&b)?;
            let r = Store::open(Path::new(dir))?.submit(&e)?;
            println!(
                "height={} success={} gas={} tx={} root={} output={} events={} deployed={}",
                r.height,
                r.success,
                r.gas,
                hex::encode(r.tx_id),
                hex::encode(r.root),
                hex::encode(&r.output),
                r.events.len(),
                r.deployed.map(hex::encode).unwrap_or_default()
            );
        }
        _ => bail!("{HELP}"),
    }
    Ok(())
}

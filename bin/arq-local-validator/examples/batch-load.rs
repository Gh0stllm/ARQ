// Generate individually signed, single-use V2 loads on a disposable chain.
use anyhow::{Result, ensure};
use arq_crypto::Keys;
use arq_types::{Action, Envelope, Id, TX_DOMAIN, Transaction};
use std::{env, fs, io::Write};
use zeroize::Zeroizing;
fn id(s: &str) -> Result<Id> {
    Ok(hex::decode(s)?
        .try_into()
        .map_err(|_| anyhow::anyhow!("bad id"))?)
}
fn main() -> Result<()> {
    let args: Vec<_> = env::args().collect();
    ensure!(
        args.len() == 8,
        "key chain receiver start_nonce height count out"
    );
    let chain = id(&args[2])?;
    ensure!(
        args[2].to_lowercase()
            != "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f",
        "test chains only"
    );
    let keys = args[1]
        .split(',')
        .map(|path| -> Result<_> {
            let key = Keys::import(&Zeroizing::new(fs::read(path)?))?;
            let address = key.policy().address();
            Ok((key, address))
        })
        .collect::<Result<Vec<_>>>()?;
    ensure!(
        matches!(keys.len(), 1 | 4),
        "expected one or four test signers"
    );
    let to = id(&args[3])?;
    let start: u64 = args[4].parse()?;
    let expiry = args[5].parse()?;
    let n: usize = args[6].parse()?;
    ensure!(
        (1..=arq_state::batch::MAX_TRANSFERS).contains(&n),
        "bad count"
    );
    let mut out = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&args[7])?;
    if n <= 3 {
        out.write_all(arq_state::batch::TAG)?;
        out.write_all(&[n as u8])?;
    } else {
        out.write_all(arq_state::batch::TAG_V2)?;
        out.write_all(&(n as u16).to_le_bytes())?;
    }
    std::thread::scope(|scope| -> Result<()> {
        let mut workers = Vec::new();
        for i in (0..n).step_by(n.div_ceil(6)) {
            let keys = &keys;
            workers.push(scope.spawn(move || -> Result<Vec<u8>> {
                let mut bytes = Vec::new();
                for j in i..(i + n.div_ceil(6)).min(n) {
                    let (key, sender) = &keys[j % keys.len()];
                    let tx = Transaction {
                        chain,
                        sender: *sender,
                        nonce: start.checked_add((j / keys.len()) as u64).unwrap(),
                        policy_version: 0,
                        expiry,
                        gas_limit: 7000,
                        max_fee_per_gas: 1,
                        action: Action::Transfer(to, 1),
                    };
                    let auth = key.sign(&tx.signing_input()?, TX_DOMAIN)?;
                    let wire = Envelope { tx, auth }.encode()?;
                    bytes.extend((wire.len() as u32).to_le_bytes());
                    bytes.extend(wire);
                }
                Ok(bytes)
            }));
        }
        for worker in workers {
            out.write_all(&worker.join().unwrap()?)?
        }
        Ok(())
    })?;
    out.sync_all()?;
    Ok(())
}

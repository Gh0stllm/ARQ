use super::*;
use arq_types::{Policy, Scheme, Signatures};
use wasmi::{Caller, Memory};

type Host<'a> = Caller<'a, Frame>;
type R<T> = Result<T, Error>;
const NS: &str = "arq_v1";
fn err(s: &'static str) -> Error {
    Error::new(s)
}
fn memory(c: &Host) -> R<Memory> {
    c.get_export("memory")
        .and_then(|e| e.into_memory())
        .ok_or_else(|| err("missing memory"))
}
fn charge(c: &mut Host, gas: u64) -> R<()> {
    let left = c.get_fuel()?;
    if gas > left {
        c.set_fuel(0)?;
        return Err(err("host out of gas"));
    }
    c.set_fuel(left - gas)
}
fn bytes(c: &mut Host, p: u32, n: u32, max: usize) -> R<Vec<u8>> {
    if n as usize > max {
        return Err(err("byte limit"));
    }
    charge(c, 10 + u64::from(n))?;
    let mut data = vec![0; n as usize];
    memory(c)?.read(&*c, p as usize, &mut data)?;
    Ok(data)
}
fn fixed<const N: usize>(c: &mut Host, p: u32) -> R<[u8; N]> {
    charge(c, 10 + N as u64)?;
    let mut b = [0; N];
    memory(c)?.read(&*c, p as usize, &mut b)?;
    Ok(b)
}
fn put(c: &mut Host, p: u32, data: &[u8]) -> R<i32> {
    charge(c, 10 + data.len() as u64)?;
    memory(c)?.write(c, p as usize, data)?;
    Ok(data.len() as i32)
}
pub(super) fn link(l: &mut Linker<Frame>) -> R<()> {
    l.func_wrap(
        NS,
        "read_args",
        |mut c: Host, p: u32, capacity: u32| -> R<i32> {
            let n = c.data().call.args.len();
            if (capacity as usize) < n {
                charge(&mut c, 10)?;
                return Ok(-1);
            }
            let data = c.data().call.args.clone();
            put(&mut c, p, &data)
        },
    )?;
    l.func_wrap(
        NS,
        "write_result",
        |mut c: Host, p: u32, n: u32| -> R<i32> {
            let b = bytes(&mut c, p, n, MAX_ARGS)?;
            c.data_mut().output = b;
            Ok(0)
        },
    )?;
    l.func_wrap(NS, "msg_sender", |mut c: Host, p: u32| -> R<()> {
        let a = c.data().call.sender;
        put(&mut c, p, &a)?;
        Ok(())
    })?;
    l.func_wrap(NS, "msg_value", |mut c: Host, p: u32| -> R<()> {
        let v = c.data().call.value.to_le_bytes();
        put(&mut c, p, &v)?;
        Ok(())
    })?;
    l.func_wrap(
        NS,
        "storage_load",
        |mut c: Host, k: u32, v: u32| -> R<i32> {
            charge(&mut c, 50)?;
            let key = fixed(&mut c, k)?;
            let frame = c.data();
            let slot = frame.world[&frame.call.address].1.slots.get(&key).copied();
            put(&mut c, v, &slot.unwrap_or([0; 32]))?;
            Ok(i32::from(slot.is_some()))
        },
    )?;
    l.func_wrap(
        NS,
        "storage_store",
        |mut c: Host, k: u32, v: u32| -> R<i32> {
            charge(&mut c, 500)?;
            let key = fixed(&mut c, k)?;
            let value = fixed(&mut c, v)?;
            let f = c.data_mut();
            let slots = Arc::make_mut(
                &mut f
                    .world
                    .get_mut(&f.call.address)
                    .expect("active contract")
                    .1
                    .slots,
            );
            if value == [0; 32] {
                slots.remove(&key);
            } else {
                if slots.len() == MAX_SLOTS && !slots.contains_key(&key) {
                    return Err(err("slot limit"));
                }
                slots.insert(key, value);
            }
            Ok(0)
        },
    )?;
    l.func_wrap(
        NS,
        "emit_log",
        |mut c: Host, p: u32, count: u32, d: u32, n: u32| -> R<i32> {
            if count > 4 || c.data().events.len() >= MAX_EVENTS {
                return Err(err("log limit"));
            }
            let tb = bytes(&mut c, p, count * 32, 128)?;
            let topics = tb.as_chunks::<32>().0.to_vec();
            let data = bytes(&mut c, d, n, 4096)?;
            let address = c.data().call.address;
            c.data_mut().events.push(Event {
                contract: address,
                topics,
                data,
            });
            Ok(0)
        },
    )?;
    l.func_wrap(NS, "return_data_size", |mut c: Host| -> R<i32> {
        charge(&mut c, 10)?;
        Ok(c.data().last.len() as i32)
    })?;
    l.func_wrap(
        NS,
        "read_return_data",
        |mut c: Host, p: u32, cap: u32| -> R<i32> {
            if (cap as usize) < c.data().last.len() {
                charge(&mut c, 10)?;
                return Ok(-1);
            }
            let data = c.data().last.clone();
            put(&mut c, p, &data)
        },
    )?;
    l.func_wrap(
        NS,
        "call_contract",
        |mut c: Host, addr: u32, val: u32, args: u32, len: u32, gas: u64| -> R<i32> {
            charge(&mut c, 500)?;
            let to = fixed(&mut c, addr)?;
            let amount = u128::from_le_bytes(fixed(&mut c, val)?);
            let args = bytes(&mut c, args, len, MAX_ARGS)?;
            let available = c.get_fuel()?;
            let portion = gas.min(available);
            let f = c.data_mut();
            f.last.clear();
            let from = f.call.address;
            let mut child = f.world.clone();
            if !child.contains_key(&to) || child[&from].0 < amount || f.depth + 1 >= MAX_DEPTH {
                return Ok(-1);
            }
            if from != to {
                child.get_mut(&from).unwrap().0 -= amount;
                let target = &mut child.get_mut(&to).unwrap().0;
                *target = target
                    .checked_add(amount)
                    .ok_or_else(|| err("value overflow"))?;
            }
            let r = frame(
                &mut child,
                Call {
                    address: to,
                    sender: from,
                    value: amount,
                    args,
                },
                portion,
                f.depth + 1,
            );
            charge(&mut c, r.gas)?;
            let f = c.data_mut();
            if !r.success {
                return Ok(-1);
            }
            if r.events.len() + f.events.len() > MAX_EVENTS {
                return Err(err("aggregate log limit"));
            }
            f.world = child;
            f.last = r.output;
            f.events.extend(r.events);
            Ok(0)
        },
    )?;
    l.func_wrap(
        NS,
        "pq_verify",
        |mut c: Host, alg: u32, k: u32, kl: u32, m: u32, ml: u32, s: u32, sl: u32| -> R<i32> {
            let scheme = match alg {
                1 => Scheme::Ml,
                2 => Scheme::Slh,
                _ => return Err(err("unknown algorithm")),
            };
            charge(&mut c, scheme.size(2000, 10000) as u64)?;
            let key = bytes(&mut c, k, kl, 1952)?;
            let msg = bytes(&mut c, m, ml, MAX_ARGS)?;
            let sig = bytes(&mut c, s, sl, 16224)?;
            let (Ok(pk), Ok(signature)) = (Policy::new(scheme, key), Signatures::new(scheme, sig))
            else {
                return Ok(0);
            };
            Ok(i32::from(
                arq_crypto::verify(&pk, &msg, b"ARQ_CONTRACT_VERIFY_V1", &signature).is_ok(),
            ))
        },
    )?;
    Ok(())
}

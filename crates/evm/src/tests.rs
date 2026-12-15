use super::*;

// Public, unfunded transaction vectors from ethers. No signing keys.
const SENDER: &str = "0x7d1a89e6b922429e5fdbf5c3a907216bec53c781";
const LEGACY: &str = "0xf86901843b9aca0082753094a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a18203e8808482a4a22da0099512b776f20b8271a018f6e30aeb7d069492028b04e020019231065775145aa077c714830b757558f971c6ffc2d493e19ac79ba27d1d97ed314ae61618ee82b7";
const TYPED: &str = "0x02f887844152510501843b9aca00843b9aca0082753094a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a18203e880d7d694a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2c001a0a3151736856d83495dfd29ac5609543421ed7af3274a300c06f191c95eecf246a02cc2bb72fc35a79c6b439d48bcc9e1db9f7d980dc03925a11de055f8871efd01";
#[test]
fn recovers_both_encodings() {
    for (n, t) in [LEGACY, TYPED].iter().enumerate() {
        let (tx, _) = wire::decode(t).unwrap();
        assert_eq!(hx(tx.caller), SENDER);
        assert_eq!(tx.access_list.len(), n);
        assert_eq!(tx.value, U256::from(1000));
        assert_eq!(tx.nonce, Some(1));
        for i in 0..t.len() {
            assert!(wire::decode(&t[..i]).is_err());
        }
        assert!(wire::decode(&format!("{t}00")).is_err());
    }
    assert!(wire::decode(&TYPED.replace("41525105", "41525106")).is_err());
}
fn fixture() -> View {
    let mut v = View::default();
    v.accounts.insert(
        SENDER.to_owned(),
        Account {
            balance: (2 * FUND).to_string(),
            nonce: 1,
            code: "0x".into(),
            ..Default::default()
        },
    );
    v
}
fn apply(view: &View, txs: Value) -> Result<(View, u64)> {
    let old = serde_json::to_vec(view)?;
    let body = [TAG, txs.to_string().as_bytes()].concat();
    let (out, gas) = execute([1; 32], 6, [2; 32], &old, &body)?;
    Ok((serde_json::from_slice(&out)?, gas))
}
#[test]
fn fee_and_replay() -> Result<()> {
    let batch = json!([{"raw":LEGACY}]);
    let (v, gas) = apply(&fixture(), batch.clone())?;
    assert_eq!(gas, 21000);
    assert_eq!(v.accounts[COLLECTOR].balance, (21000 * FEE).to_string());
    assert_eq!(
        v.accounts[SENDER].balance,
        (2 * FUND - 1000 - u128::from(gas * FEE)).to_string()
    );
    assert!(apply(&v, batch).is_err());
    assert!(apply(&fixture(), json!([{"raw":TYPED},{"raw":TYPED}])).is_err());
    Ok(())
}
#[test]
fn cannot_choose_weaker_policy() {
    let mut view = fixture();
    view.policies.insert(SENDER.into(), "0x00".into());
    for entry in [
        json!({"raw":LEGACY}),
        json!({"raw":LEGACY,"proof":"0x01"}),
        json!({"raw":LEGACY,"protected":false}),
    ] {
        assert!(apply(&view, json!([entry])).is_err());
    }
    assert!(apply(&fixture(), json!([{"raw":LEGACY,"proof":"0x01"}])).is_err());
}

#[test]
#[ignore = "run node evm/markets/tests/execute.mjs to supply disposable fixtures"]
fn market_vectors() -> Result<()> {
    use live::{PREFIX, ReturnRoute, execute, read};
    let v: Value = serde_json::from_reader(std::io::stdin().lock())?;
    let id = |name: &str| -> Id {
        [PREFIX.as_slice(), &data(v[name].as_str().unwrap()).unwrap()]
            .concat()
            .try_into()
            .unwrap()
    };
    let number = |name: &str| v[name].as_str().unwrap().parse::<u128>().unwrap();
    let route = ReturnRoute {
        escrow: [0; 20],
        limit: 0,
    };
    let seeded = v.get("seed").is_some();
    let initial = if seeded { 1_000_000_000_000_000_u128 } else { 1000_000_000_000_u128 };
    let mut balances = BTreeMap::from([(id("owner"), initial), (id("guest"), initial)]);
    let mut state = vec![];
    let mut fees = 0u128;
    let mut height = 1_900_000;
    for step in v["cases"].as_array().unwrap() {
        let name = step["label"].as_str().unwrap();
        let body = hex::decode(step["body"].as_str().unwrap())?;
        let apply = |h, raw: &[u8]| execute([34; 32], h, [0; 32], &state, raw, &balances, route);
        if name == "deploy" {
            let old = apply(live::policy::FIRST - 1, &body)?;
            assert_eq!(
                serde_json::from_slice::<Value>(&old.receipt)?["status"],
                "0x0"
            );
        }
        if name == "buy" {
            let cut = body.len() - 34419;
            assert!(apply(height, &body[..cut]).is_err());
            for at in [cut, body.len() - 1] {
                let mut broken = body.clone();
                broken[at] ^= 1;
                assert!(apply(height, &broken).is_err());
            }
        }
        let result = apply(height, &body)?;
        let receipt: Value = serde_json::from_slice(&result.receipt)?;
        println!("{name}: {} gas, status {}", result.gas, receipt["status"]);
        assert_eq!(
            receipt["status"],
            if step["success"] == true {
                "0x1"
            } else {
                "0x0"
            },
            "{name}"
        );
        if name == "deploy" {
            assert_eq!(receipt["contractAddress"], v["pad"]);
        }
        if name == "launch" {
            assert_eq!(receipt["logs"][0]["address"], v["original"]);
        }
        assert!(result.gas <= live::LIMIT);
        fees += u128::from(result.gas);
        balances = result.balances;
        state = result.state;
        if name == "ninth pool" {
            println!("Eight markets, serialized EVM state {} bytes", state.len());
            assert!(state.len() < 8_000_000);
        }
        assert_eq!(balances.values().sum::<u128>() + fees, initial * 2);
        let inspect = |method: &str| -> Result<u128> {
            let q = json!({"from":v["owner"],"to":v["pool"],"data":v[method]});
            let resp: Value = serde_json::from_str(&read(
                &state,
                &balances,
                height,
                [0; 32],
                Some(&q.to_string()),
            )?)?;
            assert_eq!(resp["success"], true);
            Ok(u128::from_str_radix(
                &resp["output"].as_str().unwrap()[2..],
                16,
            )?)
        };
        if name == "funded launch" {
            assert_eq!(receipt["contractAddress"], v["pool"]);
            assert_eq!(inspect("reserve")?, number("seed"));
            assert_eq!(balances[&id("pool")], number("seed"));
            assert_eq!(inspect("stock")?, number("supply"));
            assert_eq!(inspect("balance")?, 0);
            assert_eq!(receipt["logs"].as_array().unwrap().len(), 2);
        }
        if (name == "launch" && v["seed"].is_null()) || name == "funded launch" {
            assert_eq!(inspect("quote")?, number("tokens"));
        }
        if name == "buy" {
            assert_eq!(inspect("balance")?, number("tokens"));
            assert_eq!(inspect("reserve")?, number("amount"));
            assert!(
                execute(
                    [34; 32],
                    height + 1,
                    [0; 32],
                    &state,
                    &body,
                    &balances,
                    route
                )
                .is_err()
            );
        }
        if name == "sell" {
            assert_eq!(inspect("balance")?, 0);
            assert_eq!(inspect("stock")?, number("supply"));
            assert_eq!(inspect("reserve")?, number("amount") - number("back"));
            assert_eq!(balances[&id("pool")], inspect("reserve")?);
        }
        height += 1;
    }
    Ok(())
}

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

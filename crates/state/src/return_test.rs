use super::*;

#[test]
#[ignore = "requires a public snapshot and disposable evm/return-fixtures.mjs vectors"]
fn return_roundtrip() -> Result<()> {
    let fixture = PathBuf::from(std::env::var("ARQ_TEST_VECTORS")?);
    let db = fixture.join(format!("return-{}", std::process::id()));
    fs::create_dir(&db)?;
    let store = Store::open(&db)?;
    let mut state = Store::read_snapshot(Path::new(&std::env::var("ARQ_TEST_SNAPSHOT")?))?;
    let get = |name: &str| fs::read(fixture.join(name));
    let mut payer = [0; 32];
    payer[..12].copy_from_slice(arq_evm::live::PREFIX);
    payer[12..].copy_from_slice(&get("owner")?);
    let burn = Envelope::decode(&get("burn")?)?;
    state
        .fast
        .as_mut()
        .unwrap()
        .credit([0x79; 32], payer, 999_979_000)?;
    let initial = state.root();
    let asset = &state.fast.as_ref().unwrap().asset;
    store.write(&state)?;
    assert!(store.submit(&burn).is_err());
    for name in [
        "redirect",
        "short",
        "stale",
        "altered",
        "typed-expired",
        "typed-future",
        "typed-nonce",
        "typed-recipient",
        "typed-feeWGH0ST",
        "typed-receiveGH0ST",
        "typed-destinationChainId",
        "typed-gasLimit",
        "typed-gasPriceWei",
        "typed-callHash",
        "typed-time",
        "typed-payload",
        "typed-signature",
        "typed-parity",
        "typed-extra",
    ] {
        assert!(store.commit_batch(&get(name)?).is_err(), "{name}");
        assert_eq!(store.load()?.root(), initial);
    }
    for (name, expected) in [
        ("high-gas", "wrong return gas"),
        ("wrong-price", "expected 1 nano-wGH0ST per gas"),
    ] {
        let err = store
            .commit_batch(&get(name)?)
            .err()
            .context("altered fee accepted")?;
        assert!(err.to_string().contains(expected), "{err}");
        assert_eq!(store.load()?.root(), initial);
    }
    for (name, envelope, remainder) in [
        ("partial", "partial-burn", 99836051),
        ("type2", "burn", 0),
        ("typed-partial", "partial-burn", 99836051),
    ] {
        let mut trial = store.load()?;
        assert_eq!(trial.apply_transfer_batch(&get(name)?)?.gas, 136968);
        assert_eq!(trial.apply(&Envelope::decode(&get(envelope)?)?)?.gas, 5981);
        assert_eq!(trial.wrapped_balance(&payer), remainder);
    }
    let mut legacy = store.load()?;
    assert_eq!(legacy.apply_transfer_batch(&get("return")?)?.gas, 136968);
    let body = get("typed")?;
    let receipt = store.commit_batch(&body)?;
    assert_eq!(receipt.gas, 136968);
    drop(store);
    let store = Store::open(&db)?;
    let mid = store.load()?;
    assert_eq!(mid.root(), receipt.root);
    assert_eq!(mid.wrapped_balance(&payer), 0);
    assert!(mid.live_view(None)?.contains(&hex::encode(get("burn")?)));
    assert!(store.commit_batch(&body).is_err());
    assert!(store.commit_batch(&get("return")?).is_err());
    let mut bad = burn.clone();
    bad.tx.nonce += 1;
    assert!(store.submit(&bad).is_err());
    assert_eq!(store.load()?.root(), receipt.root);
    let done = store.submit(&burn)?;
    assert_eq!(done.gas, 5981);
    assert_eq!(done.tx_id, burn.id()?);
    assert!(store.submit(&burn).is_err());
    assert!(store.commit_batch(&body).is_err());
    assert!(store.commit_batch(&get("return")?).is_err());
    let end = store.load()?;
    assert_eq!(end.root(), done.root);
    assert_eq!(end.wrapped_balance(&payer), 0);
    let final_asset = &end.fast.as_ref().unwrap().asset;
    assert_eq!(final_asset.supply, asset.supply - 999_836_051);
    assert_eq!(final_asset.fees, asset.fees + 142949);
    assert!(end.live_view(None)?.contains("\"pendingReturn\":null"));
    Ok(())
}

#[test]
#[ignore = "requires a public snapshot and disposable evm/return-fixtures.mjs vectors"]
fn instant_return_roundtrip() -> Result<()> {
    let fixture = PathBuf::from(std::env::var("ARQ_TEST_VECTORS")?);
    let get = |name: &str| fs::read(fixture.join(name));
    let mut payer = [0; 32];
    payer[..12].copy_from_slice(arq_evm::live::PREFIX);
    payer[12..].copy_from_slice(&get("owner")?);
    let burn = Envelope::decode(&get("instant-burn")?)?;
    let old_burn = Envelope::decode(&get("burn")?)?;
    let mut state = Store::read_snapshot(Path::new(&std::env::var("ARQ_TEST_SNAPSHOT")?))?;
    let old = state.fast.as_ref().unwrap().encode();
    assert!(state.apply_transfer_batch(&get("instant-typed")?).is_err());
    let mut reserve = wrapped::FastReserve::for_escrow(deposit::INSTANT_ROUTE.unwrap().0);
    reserve.credit([0x78;32], payer, 999_979_000)?;
    state.instant = Some(reserve);
    for (i,name) in ["instant-typed", "instant-return"].iter().enumerate() {
        let db = fixture.join(format!("instant-{i}-{}",std::process::id()));
        fs::create_dir(&db)?;
        let store = Store::open(&db)?;
        store.write(&state)?;
        let initial = state.root();
        for invalid in ["typed","return","instant-redirect"] {
            assert!(store.commit_batch(&get(invalid)?).is_err(), "{invalid}");
            assert_eq!(store.load()?.root(),initial);
        }
        assert!(store.submit(&burn).is_err());
        let receipt = store.commit_batch(&get(name)?)?;
        assert_eq!(receipt.gas,136_968);
        drop(store);
        let store = Store::open(&db)?;
        let mid=store.load()?;
        assert!(mid.live_view(None)?.contains(&hex::encode(get("instant-burn")?)));
        assert!(store.submit(&old_burn).is_err());
        assert_eq!(store.load()?.root(),receipt.root);
        let done=store.submit(&burn)?;
        assert_eq!(done.gas,5_981);
        assert!(store.submit(&burn).is_err());
        assert!(store.commit_batch(&get(name)?).is_err());
        let end=store.load()?;
        assert_eq!(end.root(),done.root);
        assert_eq!(end.fast.as_ref().unwrap().encode(),old);
        assert_eq!(end.instant_balance(&payer),0);
        let asset=&end.instant.as_ref().unwrap().asset;
        assert_eq!((asset.supply,asset.fees),(142_949,142_949));
        assert!(end.live_view(None)?.contains("\"pendingReturn\":null"));
    }
    Ok(())
}

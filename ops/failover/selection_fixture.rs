// Only linked into a disposable 12-seat trial with an explicit chain pin.
pub fn fixture_epoch(chain:Id,height:u64,root:Id,legacy:Vec<Policy>,category:&[u8])->Result<Successor>{
    ensure!(hex::encode(chain)!=CHAIN && hex::encode(chain)=="FIXTURE_CHAIN"
        && legacy.len()==12 && category.len()==12*SEAT_PK_LEN && (3..24).contains(&height),
        "wrong trial");
    Ok(Successor{boundary:None,chain,height,root,committee:committee(&legacy)?,
        roster:hash(&[b"ARQ_CAT5_ROSTER_V1",&chain,category]),legacy,category:category.to_vec()})
}

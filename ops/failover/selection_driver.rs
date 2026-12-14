let epoch = arq_local_validator::handoff::fixture_epoch(chain,h-1,parent,voters.clone(),category5::KEYS)?;
    let candidate = epoch.candidate(parent,&body,&result)?;
    let wire = candidate.lock(&mut journal,me as u8,&k)?;
    if !recovery::exists(&bus,me,"selection")? {
        recovery::persist(&bus,me,"selection",&wire)?;
    }
    let mut selections=Vec::new();
    for i in 0..N {
        if recovery::exists(&bus,i,"selection")? {
            if let Ok(raw)=recovery::load(&bus,i,"selection") {
                if candidate.verify(i as u8,&raw).is_ok(){selections.push((i as u8,raw))}
            }
        }
    }
    if selections.len()<8 {
        println!("need selection");
        return Ok(());
    }
    let selected=candidate.select(&selections)?;
    ensure!(selected.prevote(me as u8)?==ballot,"proposal mismatch");

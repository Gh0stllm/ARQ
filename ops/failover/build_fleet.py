"""Build a 12- or 13-seat fixture in a disposable source tree, never in production."""
import argparse
import json
import os
import runpy
from pathlib import Path
import shutil
import subprocess
import sys

SRC = Path(__file__).resolve().parents[2]

def edit(path, changes):
    data = path.read_text()
    for before,after in changes:
        if before not in data:
            raise ValueError(f'incompatible source {path.name}: {before}')
        data=data.replace(before,after)
    path.write_text(data)

def enable_selection(d,chain):
    if len(chain)!=32 or chain.hex()=='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f':
        raise ValueError('refusing production chain')
    ops=d.parent/'source/ops/failover'
    pins=d/'bin/arq-local-validator/src/handoff.rs'
    with pins.open('a') as out:
        out.write('\n'+(ops/'selection_fixture.rs').read_text().replace('FIXTURE_CHAIN',chain.hex()))
    # The trial chain is checked above. Restrict the new primitive to this
    # exact disposable key set. No signing pin is changed in the source repo.
    plan=json.loads((d/'net/plan.json').read_text())
    assert plan['chain']==chain.hex() and len(bytes.fromhex(plan['roster']))==32
    edit(d/'bin/arq-cat5/src/lib.rs',[
        ('8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6',plan['roster'])])
    hook='    let prior = journal.recovery_phase'
    check='        authority.verify_set(&statement, &extra)?;'
    edit(ops/'quorum.rs',[
        ('    for phase in [Phase::Prevote', '    let mut prepared=None;\n    for phase in [Phase::Prevote'),
        ('journal.sign(&committee, me as u16, &k, &ballot)?','selected.vote(&mut journal,me as u8,&k,prepared.as_deref())?'),
        ('if phase == Phase::Prevote {\n            continue;', 'if phase == Phase::Prevote {\n            prepared=Some(set);\n            continue;'),
        ('let vote = authority.local_vote(me, &statement)?;', '''let vote=if h==4 {
                authority.local_vote(me,&statement)?
            } else {
                let mut secret=Zeroizing::new(Vec::new());
                File::open("arq-cat5.key")?.take(5025).read_to_end(&mut secret)?;
                selected.category_vote(&mut journal,me as u8,&k,&secret,&set)?
            };'''),
        (hook,(ops/'selection_driver.rs').read_text()+'\n'+hook),
        (check,check+'''
        ensure!(selected.statement().bytes(me as u8)==statement.bytes(me as u8),"statement mismatch");
        if body.len()==3481 && body[114]==10 && extra.iter().filter(|v|set.iter().any(|a|a.voter==u16::from(v[202]))).count()<8 {
            println!("need {}", if set.len()<=extra.len() {"precommit"}else{"cat5"}); return Ok(());
        }''')])

def build(work, seats, threshold=9, fresh=False, instant=False):
    if instant and not fresh:
        raise ValueError("instant requires fresh disposable clients")
    if fresh and (seats,threshold)!=(12,8):
        raise ValueError("fresh workload requires the 12-seat outage trial")
    if (seats,threshold) not in ((12,8),(12,9),(13,9)):
        raise ValueError("unsupported staging quorum")
    if not __debug__:
        raise RuntimeError('assertions required')
    work.mkdir(mode=0o700)
    src=work/'source'
    src.mkdir()
    for name in ('Cargo.lock','Cargo.toml','rust-toolchain.toml','bin','crates','sdk','contracts',
                 'bridge/native','bridge/burn-verifier','ops/failover','scripts/stress-category5.py'):
        dst=src/name
        dst.parent.mkdir(exist_ok=True,parents=True)
        if (SRC/name).is_dir():
            shutil.copytree(SRC/name,dst,ignore=shutil.ignore_patterns('__pycache__','target','.git'))
        else:
            shutil.copy2(SRC/name,dst)
    # Genesis through height three uses fresh disposable legacy keys. The
    # bootstrap binary has no usable Category 5 roster until fixture generation.
    v=src/'bin/arq-local-validator/src'
    (v/'mainnet/category5-roster.bin').write_bytes(bytes(seats*2656))
    edit(v/'main.rs',[('const N: usize = 4;', f'const N: usize = {seats};'),
                      ('online.len() >= 3',f'online.len() >= {threshold}')])
    edit(v/'archive.rs',[('+ 20_000','+ 48_000'),('+ 4 * arq_cat5::VOTE_SIZE','+ N * arq_cat5::VOTE_SIZE'),
                         ('(3..=N)',f'({threshold}..=N)')])
    edit(v/'category5.rs',[('4 * 2656',f'{seats} * 2656'),('seat < 4',f'seat < {seats}'),
                           ('(3..=4)',f'({threshold}..={seats})'),('votes.len() >= 3',f'votes.len() >= {threshold}')])
    edit(src/'bin/arq-cat5/src/lib.rs',[('ROSTER_SEATS: usize = 4',f'ROSTER_SEATS: usize = {seats}'),
                                       ('seat < 4',f'seat < {seats}'),('must be < 4',f'must be < {seats}')])
    edit(src/'scripts/stress-category5.py',[('seats=range(4)',f'seats=range({seats})'),
          ("write_text('0 1 2 3')","write_text(' '.join(map(str,seats)))"),
          ('ThreadPoolExecutor(4)','ThreadPoolExecutor(len(seats))'),("result['votes']=='4'","result['votes']==str(len(seats))")])
    ops=src/'ops/failover'
    edit(ops/'quorum.rs',[(f'{part}.len() < 3',f'{part}.len() < {threshold}') for part in ('set','extra')])
    edit(ops/'build.py',[('for i in range(4):',f'for i in range({seats}):')])
    d=work/'ledger'
    if instant:
        # Only this disposable tree receives simulated deposit balances.
        # No network RPC, live signer or production configuration is used.
        edit(src/'crates/state/src/deposit.rs', [
            ('INSTANT_ROUTE: Option<([u8;20],u64)> = Some((BOUND_ESCROW, 86_998));',
             'INSTANT_ROUTE: Option<([u8;20],u64)> = Some(([231,138,15,126,89,140,200,176,187,135,137,75,15,96,221,42,136,214,168,171],0));'),
            ('address == escrow && first > 4 && height >= first','address == escrow && first == 0 && height <= 24'),
            ('address != FAST_ESCROW && hex::encode(chain) == MAINNET','address != FAST_ESCROW && hex::encode(chain) != MAINNET')])
        edit(src/'crates/state/src/lib.rs', [
            ('wrapped: None,','wrapped: Some(wrapped::Wrapped::pilot([6;20],[85;20],network,allocations[0].0)),'),
            ('fast: None,','''fast: Some({
                let mut old=wrapped::FastReserve::new();
                old.credit([4;32],allocations[0].0,1000)?;
                old
            }),'''),
            ('instant: None,','''instant: Some({
                ensure!(allocations.len()==3 && hex::encode(chain)!=deposit::MAINNET, "test clients");
                let mut pool=wrapped::FastReserve::for_escrow(deposit::INSTANT_ROUTE.unwrap().0);
                for (i,(id,_)) in allocations.iter().enumerate(){
                    pool.credit([1+i as u8;32],*id,1_000_000_000)?;
                }
                pool
            }),''')])
        edit(src/'bin/arq-wallet/src/main.rs', [('["transfer", to, n] =>', '''["trial-burn", n] => Action::WrappedBurn {
                    escrow: [231,138,15,126,89,140,200,176,187,135,137,75,15,96,221,42,136,214,168,171],
                    recipient: [85;20], units:n.parse()?
                },
                ["transfer", to, n] =>''')])
    if fresh:
        # Register a distinct disposable client on each host at bootstrap.
        edit(src/'scripts/stress-category5.py',[
            ('    signers=[sender]', """    signers=[sender]
    signers.extend(wallet('keygen','ml',root/f'sender{i}.arqkey') for i in (1,2))"""),
            ('        sign(h-1,h,out,h==1)',"""        client=key if h==1 else root/f'sender{h-1}.arqkey'
        wallet('sign',client,chain,signers[h-1],0,0,h,70000,1,out,'register')""")])
        target=ops/'quorum.rs'
        code=target.read_text()
        start=code.index('    let manifest =')
        end=code.index('    let result =',start)
        # Keep the original chain exclusion and independently execute every payment.
        target.write_text(code[:start]+'''    ensure!((4..=24).contains(&h) && body.len()==3473
        && body[114]==1, "expected a fresh staging transfer");
''' +code[end:])
        # Do not publish a certified block early when its predecessor needed
        # a replacement proposer. Both quorums have to verify before this wait.
        edit(target,[('        archive::save(&dir,', '''        let epoch: u64 = std::env::var("ARQ_TRIAL_SLOT_START")?.parse()?;
        let publication = std::time::UNIX_EPOCH
            .checked_add(Duration::from_secs(epoch)).context("epoch overflow")?
            .checked_add(Duration::from_millis((h-4)*5000+4000)).context("slot overflow")?;
        if let Ok(delay) = publication.duration_since(std::time::SystemTime::now()) {
            ensure!(delay<=Duration::from_secs(5), "premature proposal");
            std::thread::sleep(delay);
        }
        archive::save(&dir,''')])
    if instant:
        edit(target,[("body.len()==3473\n        && body[114]==1",
                      "if matches!(h,7|11|15) {body.len()==3481 && body[114]==10} else {body.len()==3473 && body[114]==1}")])
    builder=runpy.run_path(str(ops/'build.py'))
    builder['prepare'](d,1 if fresh else 120)
    path=d/'net/plan.json'
    plan=json.loads(path.read_text())
    chain=bytes.fromhex(plan['chain'])
    if len(chain)!=32 or plan['chain']=='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f':
        raise ValueError("disposable chain required")
    plan.update(voting_threshold=threshold)
    if fresh:
        plan.update(fresh=True,schedule={},instant=instant)
    path.write_text(json.dumps(plan,sort_keys=True))
    if threshold==8:
        # Only this freshly generated 12-key test chain can use the exception.
        # Check distinct authenticated seats in Committee::quorum as usual.
        original='ensure!(3 * weight > 2 * self.total, "insufficient voting power");'
        guard=f"""if expected.chain == {list(chain)} && expected.height >= 4
            && self.members.len() == 12 && self.total == 12 {{
            ensure!(weight >= 8, "insufficient trial votes");
        }} else {{
            {original}
        }}"""
        edit(d/'crates/consensus/src/certificates.rs',[(original,guard)])
    if instant:
        # Separate raw bridge keys exist only inside each disposable worker.
        shutil.copy2(ops/'attest.rs',d/'bin/arq-local-validator/src/attest.rs')
        edit(d/'bin/arq-local-validator/Cargo.toml', [('[dependencies]', '[dependencies]\nsha3.workspace = true\nk256 = { version = "=0.13.4", default-features = false, features = ["ecdsa"] }')])
        edit(d/'bin/arq-local-validator/src/main.rs', [
            ('mod archive;', 'mod archive;\nmod attest;'),
            ('let args: Vec<_> = std::env::args().skip(1).collect();',
             'let args: Vec<_> = std::env::args().skip(1).collect();\n    if let [cmd,seat,expiry] = args.as_slice() && cmd == "attest" {return attest::attest(seat.parse()?,expiry.parse()?);}')])
        subprocess.run(['cargo','check','--release','--offline','-p','arq-local-validator'],cwd=d,
                       env={**os.environ,'CARGO_TARGET_DIR':str(d/'target')},check=True)
    if fresh:
        enable_selection(d,chain)
    builder['compile_trial'](d)
    if fresh:
        subprocess.run(['cargo','build','--release','--locked','--offline','--target',
                        'x86_64-unknown-linux-musl','-p','arq-wallet'],cwd=d,check=True,
                        env={**os.environ,'CARGO_TARGET_DIR':str(d/'target'),
                             'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER':'rust-lld'})
    subprocess.run(['cargo','build','--release','--locked','--offline','-p','arq-local-validator','-p','arq-node'],
                   cwd=d,check=True,env={**os.environ,'CARGO_TARGET_DIR':str(d/'target')})

if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work",type=Path)
    parser.add_argument("seats",type=int)
    parser.add_argument("--threshold",type=int,choices=(8,9),default=9)
    parser.add_argument("--fresh",action="store_true")
    parser.add_argument("--instant",action="store_true")
    args=parser.parse_args()
    build(args.work.resolve(),args.seats,args.threshold,args.fresh,args.instant)

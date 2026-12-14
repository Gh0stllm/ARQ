"""Replay 21 already-finalized payment blocks with disposable signing keys.
Requires a private build_fleet.py fixture. No mainnet signer or submission path.
"""
import hashlib, json, os, shutil, subprocess, sys
from pathlib import Path
from build_fleet import edit
HERE=Path(__file__).resolve().parent
CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'

def build(fixture,checkpoint,out):
    if not __debug__:
        raise ValueError('assertions required')
    os.umask(0o077)
    net=fixture/'net'
    plan=json.loads((net/'plan.json').read_text())
    assert plan['voting_threshold']==8 and plan['chain']!=CHAIN
    report=json.loads(subprocess.check_output(['node',HERE/'checkpoint.mjs',checkpoint,net]))
    anchor=report['height']
    committee=report['shadow']['committee']
    snapshot=checkpoint/'val-0/db/snapshot'
    out.mkdir(mode=0o700)
    for name in ['Cargo.toml','Cargo.lock','rust-toolchain.toml','bin','crates','sdk',
                 'contracts','bridge/native','bridge/burn-verifier']:
        old=fixture/name
        if old.is_dir():shutil.copytree(old,out/name)
        else:shutil.copyfile(old,out/name)
    work=out/'net'
    work.mkdir()
    shutil.copytree(net/'public',work/'public')
    (work/'genesis').mkdir()
    shutil.copyfile(snapshot,work/'genesis/snapshot')
    for i in range(12):
        seat=work/f'val-{i}'
        for sub in ['blocks','db','signer']:
            (seat/sub).mkdir(parents=True)
        shutil.copyfile(snapshot,seat/'db/snapshot')
        shutil.copyfile(net/f'val-{i}/vote.arqkey',seat/'vote.arqkey')
        shutil.copytree(net/f'cat{i}',work/f'cat{i}')
    bodies=work/'bodies'
    bodies.mkdir()
    schedule={}
    hashes=bytearray()
    for h in range(anchor+1,anchor+22):
        cert=(checkpoint/'certs'/str(h)).read_bytes()
        body=cert[39:39+int.from_bytes(cert[35:39],'little')]
        (bodies/str(h)).write_bytes(body)
        schedule[str(h)]=hashlib.sha256(body).hexdigest()
        hashes.extend(hashlib.sha3_256(body).digest())
    info=dict(chain=CHAIN, schedule=schedule, voting_threshold=8, checkpoint=report)
    (work/'plan.json').write_text(json.dumps(info))
    src=out/'bin/arq-local-validator/src'
    (src/'schedule.bin').write_bytes(hashes)
    for f in [src/'category5.rs',out/'bin/arq-cat5/src/lib.rs']:
        edit(f,[(plan['chain'],CHAIN),(plan['roster'],report['shadow']['roster'])])
    # The trial committee may issue certificates only for this historic window.
    edit(out/'crates/consensus/src/certificates.rs',[
        (f"expected.chain == {list(bytes.fromhex(plan['chain']))} && expected.height >= 4",
         f"expected.chain == {list(bytes.fromhex(CHAIN))} && self.id == {list(bytes.fromhex(committee))} && ({anchor+1}..={anchor+21}).contains(&expected.height)")])
    q=src/'quorum.rs'
    data=q.read_text()
    begin=data.index('            && hex::encode(chain)')
    end=data.index('    let parent =',begin)
    data=data[:begin]+f'''            && ({anchor+1}..={anchor+21}).contains(&h),
        "outside signed replay window"
    );
    let expected_roots: [[u8;32];22] = {list(map(lambda r:list(bytes.fromhex(r)),report['roots']))};
    ensure!(ledger.root()==expected_roots[(h-{anchor+1}) as usize], "unexpected parent");
'''+data[end:]
    q.write_text(data)
    edit(q,[('h - 4',f'h - {anchor+1}'),
            ('result.success && result.height == h',f'result.success && result.height == h && result.root==expected_roots[(h-{anchor}) as usize]'),
            ('let mut journal = Journal::open(&dir.join("signer"), chain, &k.policy())?;',f'''
    ensure!(committee.id()=={list(bytes.fromhex(committee))},"wrong disposable committee");
    let path = dir.join("signer").join("checkpoint");
    let mut journal = if h=={anchor+1} && !path.try_exists()? {{
        Journal::create(&path,chain,&k.policy())?
    }} else {{
        Journal::open(&path,chain,&k.policy())?
    }};''')])
    edit(src/'archive.rs',[
        ('ledger.height() == 0 && tip.chain() == ledger.chain()',
         f'ledger.height() == {anchor} && ledger.root()=={list(bytes.fromhex(report["roots"][0]))} && tip.chain() == ledger.chain()'),
        ('for h in 1..=tip.height() {',f'for h in {anchor+1}..=tip.height() {{')])
    # Compile only the isolated copy with this trial's two public roster pins.
    # The scope guard in checkpoint.mjs excludes the four production signers.
    chain=bytes.fromhex(CHAIN)
    legacy=[(work/'public'/f'vote-{i}').read_bytes() for i in range(12)]
    category=[(work/f'cat{i}'/'key.pub').read_bytes() for i in range(12)]
    def pins(n):
        old=b''.join(k+bytes([1])+bytes(7) for k in legacy[:n])
        return (hashlib.sha3_256(b'ARQ_COMMITTEE_V1'+old).hexdigest(),
                hashlib.sha3_256(b'ARQ_CAT5_ROSTER_V1'+chain+b''.join(category[:n])).hexdigest())
    previous,current=pins(4),pins(12)
    assert current==(committee,report['shadow']['roster'])
    # Existing checkpoint verifier excludes production seats. Also forbid
    # any trial public key reused among the 12 generated seats.
    assert len(set(legacy))==len(set(category))==12
    path=src/'handoff.rs'
    import re
    hashes=re.findall(r'"([0-9a-f]{64})"',path.read_text().split('const ENTRY')[0])
    assert len(hashes)==5 and hashes[0]==CHAIN and not set(hashes)&set(previous+current)
    edit(path,list(zip(hashes[1:],previous+current)))
    (src/'bin').mkdir(exist_ok=True)
    shutil.copyfile(HERE/'fixture_transition.rs',src/'bin/fixture-transition.rs')
    compile_shadow(out)
    subprocess.run([out/'target/release/fixture-transition'],cwd=out,check=True)
    subprocess.run([out/'target/release/arq-local-validator','verify-handoff',
                    work/'genesis',work/'genesis/transition.bin'],check=True)

def compile_shadow(out):
    work=out/'net'
    report=json.loads((work/'plan.json').read_text())['checkpoint']
    anchor=report['height']
    edit(out/'crates/state/src/qwen_execution.rs',[('me < 4 && SEAT','me < 12 && SEAT')])
    env={**os.environ,'CARGO_TARGET_DIR':str(out/'target'),'CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER':'rust-lld'}
    for flags in [[],['--target','x86_64-unknown-linux-musl']]:
        subprocess.run(['cargo','build','--release','--locked','--offline','--features','arq-local-validator/qwen-execution-v2',
                        '-p','arq-node','-p','arq-local-validator',*flags],cwd=out,env=env,check=True)
    status=subprocess.check_output([out/'target/release/arq-node','status',work/'genesis'],text=True)
    assert dict(x.split('=',1) for x in status.split())['root']==report['roots'][0]
    print('Verified anchor',anchor,'through',anchor+21,'with',report['transfers'],'transfers')

if __name__=='__main__':
    build(*(Path(a).resolve() for a in sys.argv[1:]))

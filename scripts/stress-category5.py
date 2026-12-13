"""Isolated local validators. Temporary network pins and per-socket buffer sizing for macOS."""
import hashlib,json,math,os,shutil,struct,subprocess,sys,tempfile,time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

source=Path(__file__).resolve().parents[1]
seats=range(4)
validator='arq-local-validator'
clock=time.perf_counter
def fields(s):return dict(f.split('=',1) for f in s.split() if '=' in f)
def sha(b):return hashlib.sha3_256(b).hexdigest()
def stats(samples):
    a=sorted(samples)
    return dict(n=len(a),seconds=sum(a),median_s=a[math.ceil(len(a)*.5)-1],
                p95_s=a[math.ceil(len(a)*.95)-1],max_s=max(a),over_5s=sum(x>5 for x in a))

def bench(d,rounds,export=False,multi=False):
    env={**os.environ,'CARGO_TARGET_DIR':str(d/'target')}
    for item in ['Cargo.toml','Cargo.lock','rust-toolchain.toml','bin','crates','sdk','contracts','bridge/native','bridge/burn-verifier']:
        if (source/item).is_dir():shutil.copytree(source/item,d/item)
        else:shutil.copyfile(source/item,d/item)
    if sys.platform=='darwin' and not export:
        # macOS defaults to 8192-byte Unix stream buffers. A simultaneous
        # exchange requires room for a full 34622-byte signed vote plus framing.
        p=d/'bin/arq-local-validator/src/main.rs'
        text=p.read_text()
        marker='let t = Some(Duration::from_secs(25));'
        assert text.count(marker)==1
        p.write_text(text.replace(marker, """
        use std::os::fd::AsRawFd;
        unsafe extern "C" {
            fn setsockopt(fd:i32,level:i32,opt:i32,val:*const i32,len:u32)->i32;
        }
        let size=131072i32;
        for opt in [0x1001,0x1002] {
            // Darwin SOL_SOCKET, SO_SNDBUF and SO_RCVBUF. Valid i32 for the call.
            ensure!(unsafe {setsockopt(s.as_raw_fd(),0xffff,opt,&size,4)}==0,"socket sizing failed");
        }
        """+marker))
    def build():
        subprocess.run(['cargo','build','--locked','--offline','--release','-q','-p',validator,'-p','arq-wallet','-p','arq-node','-p','arq-cat5'],cwd=d,env=env,check=True)
    build()
    root=d/'net'
    root.mkdir(mode=0o700)
    def run(name,*args,seat=None):
        options=env if seat is None else {**env,'CREDENTIALS_DIRECTORY':str(root/f'cat{seat}')}
        p=subprocess.run([d/'target/release'/name,*map(str,args)],env=options,timeout=75,capture_output=True,text=True)
        if p.returncode:raise RuntimeError(name+': '+p.stderr)
        return p.stdout.strip()
    def wallet(*args):return run('arq-wallet',*args)
    def node(*args):return run('arq-node',*args)
    def db(i):return root/f'val-{i}/db'
    public=root/'public'
    public.mkdir()
    for i in seats:
        db(i).parent.mkdir()
        for role in ['peer','vote']:
            key=db(i).parent/(role+'.arqkey')
            wallet('keygen','ml',key)
            wallet('export-policy',key,public/f'{role}-{i}')
        cat=root/f'cat{i}'
        run('arq-cat5','keygen',cat)
        (cat/'key.sec').rename(cat/'arq-cat5.key')
    key=root/'sender.arqkey'
    sender=wallet('keygen','ml',key)
    receiver=wallet('keygen','ml',root/'receiver.arqkey')
    network=sha(b'ARQ_LOAD_TEST_V1'+os.urandom(32))
    signers=[sender]
    if multi:
        assert export
        signers.extend(wallet('keygen','ml',root/f'sender{i}.arqkey') for i in (1,2,3))
    allocations=[field for addr in signers for field in [addr,1000000000000]]
    ids={node('init',store,network,*allocations) for store in [root/'genesis',*[db(i) for i in seats]]}
    assert len(ids)==1
    chain=ids.pop()
    def sign(n,h,out,register=False):
        if multi:
            wallet('sign',key if h==1 else root/f'sender{h-1}.arqkey',chain,signers[h-1],0,0,h,70000,1,out,'register')
            return
        wallet('sign',key,chain,sender,n,0,h,70000 if register else 7000,1,out,
               *(['register'] if register else ['transfer',receiver,1]))
    def commit(h,raw):
        bus=root/str(h)
        bus.mkdir()
        (bus/'participants').write_text('0 1 2 3')
        (bus/'candidate.tx').write_bytes(raw)
        start=clock()
        with ThreadPoolExecutor(4) as pool:
            results=set(pool.map(lambda i:run(validator,root,i,bus,seat=i),seats))
        elapsed=clock()-start
        assert len(results)==1
        result=fields(results.pop())
        assert int(result['height'])==h and result['votes']=='4'
        return elapsed,result['root']
    for h in range(1,4):
        out=root/f'boot{h}'
        sign(h-1,h,out,h==1)
        _,anchor=commit(h,out.read_bytes())
    keys=b''.join((root/f'cat{i}/key.pub').read_bytes() for i in seats)
    roster=sha(b'ARQ_CAT5_ROSTER_V1'+bytes.fromhex(chain)+keys)
    (d/'bin/arq-local-validator/src/mainnet/category5-roster.bin').write_bytes(keys)
    for f in ['bin/arq-cat5/src/lib.rs','bin/arq-local-validator/src/category5.rs']:
        p=d/f
        data=p.read_text()
        for old,new in [('72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f',chain),
                        ('f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a',roster),
                        ('16697a669035db6fbf83273e49c7f2b521d81875f646d579e72b5e5d3fa18404',anchor)]:
            if 'validator' in f or new!=anchor:assert old in data
            data=data.replace(old,new)
        p.write_text(data)
    if export:
        sign(3,4,root/'activation')
        (root/'fixture.json').write_text(json.dumps(dict(chain=chain,sender=sender,signers=signers,receiver=receiver,anchor=anchor,roster=roster)))
        return
    build()
    sign(3,4,root/'activation')
    commit(4,(root/'activation').read_bytes())
    print('Category 5 active on isolated chain',chain,flush=True)
    def batch(n,h,start):
        body=b'ARQ_TRANSFER_BATCH_V1'+bytes([n])
        for j in range(n):
            path=root/f'tx-{h}-{j}-{n}'
            sign(start+j,h,path)
            raw=path.read_bytes()
            body+=struct.pack('<I',len(raw))+raw
        return body
    probe=root/'four'
    probe.write_bytes(batch(4,5,4))
    try:run(validator,'preview-batch',db(0),probe)
    except RuntimeError as e:
        if 'invalid batch size' not in str(e):raise
    else:raise RuntimeError('Four accepted')
    samples=[]
    nonce=4
    for h,n in enumerate([1,2,3]*5+[3]*rounds,5):
        t=clock()
        raw=batch(n,h,nonce)
        path=root/'preview'
        path.write_bytes(raw)
        expected=fields(run(validator,'preview-batch',db(0),path))
        assert expected['tx']==sha(raw)
        duration,state=commit(h,raw)
        total=clock()-t
        assert state==expected['root']
        nonce+=n
        samples.append(dict(height=h,transfers=n,commit_s=duration,total_s=total,root=state))
        print(h,n,round(total,4),flush=True)
    for i in seats:
        assert int(fields(node('account',db(i),sender))['nonce'])==nonce
        assert int(fields(node('account',db(i),receiver))['balance'])==nonce-1
        audit=fields(run(validator,'audit-seat',root,i))
        assert int(audit['certified_height'])==h and audit['root']==state
        print('audited seat',i,flush=True)
    def summarize(group):
        metrics=stats([s['total_s'] for s in group])
        count=sum(s['transfers'] for s in group)
        metrics.update(transfers=count,tps=count/metrics['seconds'],commit=stats([s['commit_s'] for s in group]))
        return metrics
    return dict(chain=chain,platform=os.uname().machine,mac_socket_bytes=131072 if sys.platform=='darwin' else None,validators=4,audits=4,four_rejected=True,
                method='Local sequential rounds, four concurrent validator processes. Transfer signing, preview, consensus and disk commit. No scheduler or public RPC.',
                all=summarize(samples),saturated=summarize(samples[-rounds:]),samples=samples)

if __name__=='__main__':
    if not __debug__:raise RuntimeError('Assertions required')
    with tempfile.TemporaryDirectory(prefix='aq-',dir='/tmp') as directory:
        result=bench(Path(directory),int(sys.argv[2]) if len(sys.argv)>2 else 30)
        with open(sys.argv[1],'x') as output:json.dump(result,output,indent=2)
        print(result['all'],result['saturated'])

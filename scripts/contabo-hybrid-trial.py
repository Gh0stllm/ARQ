"""Run only inside the isolated test service. All funds and keys are disposable."""
import hashlib,json,os,shutil,subprocess,sys,time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

if not __debug__: raise RuntimeError('assertions required')
clock=time.monotonic
root=Path('net')
meta=json.loads((root/'fixture.json').read_text())
chain=meta['chain']
assert chain!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
assert len(meta['signers'])==4
val='arq-local-validator'
seats=range(4)
size,peak=map(int,sys.argv[1:3])
overlap='--serial' not in sys.argv[3:]
assert all(4<=n<=10000 and n%4==0 for n in (size,peak))
assert shutil.disk_usage('.').free>20*1024**3
cgroup=Path('/sys/fs/cgroup'+Path('/proc/self/cgroup').read_text().strip().split('::')[1])
def log(event,**fields):
    print(json.dumps(dict(event=event,**fields)),flush=True)
def run(*args,cat=None,reject=None):
    env={**os.environ,'CREDENTIALS_DIRECTORY':str(cat or 'none')}
    proc=subprocess.run(['./'+str(args[0]),*map(str,args[1:])],capture_output=True,text=True,timeout=150,env=env)
    if reject:
        assert proc.returncode and 'Error:' in proc.stderr and reject in proc.stderr, (reject,proc.returncode,proc.stderr[:300])
        return
    if proc.returncode: raise RuntimeError(str(args[:4])+proc.stderr[:400])
    return proc.stdout.strip()
def fields(s):return dict(x.split('=',1) for x in s.split() if '=' in x)
def replica(r,i):return r/f'val-{i}'
def standby(i):return Path(f'standby-{i}')
def db(r,i):return replica(r,i)/'db'
def cert(h,i=2):return replica(root,i)/'blocks'/str(h)
def status(r,i):return fields(run(val,'hybrid-status',r,i,'-'))
def replay(r,i,h):return fields(run(val,'replay',r,i,cert(h)))['root']
def parallel(indices,op):
    with ThreadPoolExecutor(4) as pool:return list(pool.map(op,indices))
promoted={}
def credentials(i):
    if i in promoted:return replica(root,i)/'cat'
    return root/f'cat{i}'
def commit(h,active):
    bus=root/str(h)
    (bus/'participants').write_text(' '.join(map(str,active)))
    results=parallel(active,lambda i:run(val,root,i,bus,cat=credentials(i)))
    assert len(set(results))==1
    out=fields(results[0])
    assert int(out['height'])==h and int(out['votes'])==len(active)
    for i in active:
        with cert(h,i).open('rb') as f:
            assert f.read(19)==(b'ARQ_LOCAL_COMMIT_V3' if h>4 else b'ARQ_LOCAL_COMMIT_V2')
            f.seek(16,1)
            n=int.from_bytes(f.read(4),'little')
            assert n==(bus/'candidate.tx').stat().st_size
            f.seek(n,1)
            assert f.read(1)==bytes([len(active)])
            f.seek(len(active)*3312,1)
            assert f.read(1)==bytes([len(active)])
            signed=[]
            for j in active:
                v=f.read(34622)
                assert len(v)==34622
                signed.append(v[-34420])
            assert signed==list(active),signed
    return out['root']
def copy_public(r):
    for name in ['public','genesis']:shutil.copytree(root/name,r/name)
def saved(r,i):
    copy_public(r)
    shutil.copytree(db(root,i),db(r,i))
    shutil.copytree(replica(root,i)/'blocks',replica(r,i)/'blocks')
log('start',chain=chain,quota=(cgroup/'cpu.max').read_text().strip(),validator=hashlib.sha256(Path(val).read_bytes()).hexdigest(),size=size,peak=peak,overlap=overlap)
(root/'4').mkdir()
(root/'activation').rename(root/'4/candidate.tx')
tip=commit(4,seats)
log('activated',height=4,root=tip)
if Path('committee.py').is_file():
    import committee
    committee.benchmark(sys.modules[__name__])
    sys.exit(0)
candidates=[]
for i in range(2):
    r=standby(i)
    copy_public(r)
    shutil.copytree(root/'genesis',db(r,i))
    info=fields(run(val,'hybrid-init',r,i,'-'))
    candidates.append(info)
    for h in range(1,5):assert replay(r,i,h)
    assert status(root,i)['vote']!=info['vote']
    log('standby',seat=i,**info)
import enroll
for i in range(32):
    r=Path('extra')/str(i)
    copy_public(r)
    shutil.copytree(root/'genesis',db(r,0))
registry=enroll.prepare(val,root,candidates,standby,run,log)
saved(Path('before'),2)
# Candidate has synchronized the chain but is not allowed to vote yet.
(root/'4/admission').write_bytes(b'')
run(val,standby(0),0,root/'4',cat=replica(standby(0),0)/'cat',reject='local key mismatch')
log('rejected',test='premature vote')
keys=','.join(['net/sender.arqkey']+[f'net/sender{i}.arqkey' for i in (1,2,3)])
nonce=1
total=0
durations=[]
def generate(height,first_nonce):
    started=clock()
    count=size if height<=12 else peak
    folder=root/str(height)
    folder.mkdir()
    run('batch-load',keys,chain,meta['receiver'],first_nonce,height,count,folder/'candidate.tx')
    return clock()-started
# The four funding accounts can sign their next transfers while the standbys
# replay a finalized block. Nothing is signed before the timed workload.
signers=ThreadPoolExecutor(1)
queued=None
start=clock()
for h in range(5,19):
    target=start+(h-5)*5
    time.sleep(max(0,target-clock()))
    t=clock()
    if h-1 in (8,12):
        i=(h-9)//4
        # Switch to a separately replayed database and journal. No incumbent key transfer.
        replica(root,i).rename(Path(f'retired-{i}'))
        replica(standby(i),i).rename(replica(root,i))
        promoted[i]=candidates[i]['vote']
    n=size if h<=12 else peak
    bus=root/str(h)
    ticket=bus/'admission'
    def apply():
        if h<=12:
            i=(h-5)//4
            mode='hybrid-handoff' if h%4==0 else 'hybrid-mine'
            proof=standby(i)/'proof'
            extra=[proof] if h%4==0 else []
            info=fields(run(val,mode,standby(i),i,bus/'draft',*extra))
            (bus/'draft').rename(ticket)
            if h%4==3:
                run(val,'hybrid-seal',standby(i),i,proof,ticket)
            return info
        ticket.write_bytes(b'')
        return {}
    with ThreadPoolExecutor(1) as pool:
        if queued is None:
            signing=generate(h,nonce)
        else:
            signing=queued.result()
        application=pool.submit(apply)
        ready=clock()
        active=range(3) if h==17 else seats
        tip=commit(h,active)
        info=application.result()
        end=clock()
    nonce+=n//4
    total+=n
    if overlap and h<18:
        queued=signers.submit(generate,h+1,nonce)
    if h<=12:
        synchronized=parallel(range((h-5)//4,2),lambda seat:replay(standby(seat),seat,h))
        assert set(synchronized)=={tip}
    if h==17:
        assert replay(root,3,h)==tip
    finish=clock()
    if h in (9,13):
        i=(h-9)//4
        assert status(root,i)['vote']==candidates[i]['vote']
        registry.finish(h-4,candidates[i]['candidate'],True)
        assert registry.status(candidates[i]['candidate'])['status']=='active'
    durations.append(finish-target)
    log('block',height=h,n=n,signing_s=signing,active=list(active),miners=list(promoted),root=tip,prep_s=ready-t,
        commit_s=end-ready,landed_s=end-target,synced_s=finish-target,offset_s=t-start,
        deadline=end<=target+5,work=info)
    if finish-target>12:raise RuntimeError('stopping overdue run')
signers.shutdown()
time.sleep(max(0,start+70-clock()))
log('cadence',tx=total,elapsed=clock()-start,slowest_with_sync=max(durations))
for i in range(2):
    assert status(root,i)['vote']==candidates[i]['vote']
    log('active_miner',seat=i,**status(root,i))
def audit(i):
    row=fields(run(val,'audit-seat',root,i))
    assert row['root']==tip and row['certified_height']=='18'
    for addr in meta['signers']:
        assert int(fields(run('arq-node','account',db(root,i),addr))['nonce'])==nonce
    assert int(fields(run('arq-node','account',db(root,i),meta['receiver']))['balance'])==total
    log('audit',seat=i,**{'root':row['root']})
parallel(seats,audit)
# Replay from height four. Negative paths must leave the database unchanged.
r=Path('before')
def reject(label,reason,*args):
    old=run('arq-node','status',db(r,2))
    run(val,*args,reject=reason)
    assert old==run('arq-node','status',db(r,2))
    log('rejected',test=label)
def bad(label,reason,ticket):
    Path('bad').write_bytes(ticket)
    reject(label,reason,'hybrid-check',r,2,'bad')
def ticket(h):return (root/str(h)/'admission').read_bytes()
def flip(raw,idx):
    data=bytearray(raw);data[idx]^=1;return data
bad('premature handoff','invalid ticket tag',ticket(8))
bad('forged work','invalid work',flip(ticket(5),1+3*1953+2656))
bad('wrong voting signature','verification',flip(ticket(5),-34663))
bad('operator proof omitted','truncated encoding',ticket(5)[:-34662])
bad('operator proof altered','SLH-DSA',flip(ticket(5),-1))
bad('substituted applicant','vote statement mismatch',ticket(5)[:-34662]+ticket(9)[-34662:])
bad('duplicate identity','key reuse',ticket(5)[:1954]+ticket(5)[1:1954]+ticket(5)[3907:])
for h in range(5,19):
    if h==6: bad('replayed share','invalid work',ticket(5))
    if h==8:
        bad('invalid SLH possession','SLH-DSA',flip(ticket(8),-1))
        bad('invalid ML possession','ML-DSA',flip(ticket(8),-29793))
        bad('absent proof','truncated encoding',ticket(8)[:33])
        bad('other nominee proof','vote statement mismatch',ticket(8)[:33]+ticket(12)[33:])
    if h==9:
        # Valid miner keys and work, fresh credential from the trusted issuer,
        # but the first miner already holds a seat under this same identity.
        bad('second seat under active operator ID','operator already seated',
            ticket(9)[:-34662]+Path('conflict.credential').read_bytes())
    if h==9:bad('retired candidate resubmission','key reuse',ticket(5))
    if h==8:bad('wrong successor','handoff mismatch',flip(ticket(8),1))
    if h==16:bad('missing work window','incomplete work window',ticket(8))
    if h==9:
        old=Path('retired-0')
        oldroot=Path('oldroot')
        copy_public(oldroot)
        old.rename(replica(oldroot,0))
        reject('retired voter','local key mismatch',oldroot,0,root/'9')
    if h==13:
        bad('stale miner keys','key reuse',ticket(9))
    if h==8:
        raw=cert(h).read_bytes()
        Path('broken').write_bytes(raw[:-len(ticket(h))-4]+bytes(4))
        reject('stripped handoff','verification','replay',r,2,'broken')
    if h==17:
        data=cert(h).read_bytes()
        off=39+int.from_bytes(data[35:39],'little')
        assert data[off]==3
        start=off+1+3*3312+1
        dup=bytearray(data)
        dup[start+34622:start+69244]=dup[start:start+34622]
        Path('broken').write_bytes(dup)
        reject('duplicate Category 5 vote','duplicate Category 5 voter','replay',r,2,'broken')
        Path('broken').write_bytes(flip(data,start+34622-29793))
        reject('altered ML vote','ML-DSA-87','replay',r,2,'broken')
        altered=bytearray(data)
        altered[off+1+3*3312]=2
        Path('broken').write_bytes(altered)
        reject('two Category 5 votes','invalid Category 5 certificate size','replay',r,2,'broken')
    if h in (8,9,13):
        data=cert(h).read_bytes()
        Path('broken').write_bytes(flip(data,-len(ticket(h))-5))
        reject('altered certificate at '+str(h),'SLH-DSA','replay',r,2,'broken')
    assert replay(r,2,h)
assert fields(run('arq-node','status',db(r,2)))['root']==tip
log('replayed',height=18,root=tip)
log('done',peak_bytes=int((cgroup/'memory.peak').read_text()))

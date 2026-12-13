"""Disposable benchmark worker. No connection to the mainnet RPC or credentials."""
from pathlib import Path
import concurrent.futures,json,os,time,subprocess,sys,hashlib,struct,shutil
from concurrent.futures import ThreadPoolExecutor
clock=time.monotonic
def log(**info): print(json.dumps(info),flush=True)
def cmd(name,*args,seat=None):
    env={**os.environ,'CREDENTIALS_DIRECTORY':'net/cat'+str(seat)}
    proc=subprocess.run(['./'+name,*map(str,args)],env=env,timeout=150,capture_output=True,text=True)
    if proc.returncode: raise RuntimeError(proc.stderr[:300])
    return proc.stdout.strip()
val='arq-local-validator'
root=Path('net')
meta=json.loads((root/'fixture.json').read_text())
chain=meta['chain']
assert chain!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
def fields(s):return dict(x.split('=',1) for x in s.split() if '=' in x)
def db(i):return root/f'val-{i}/db'
def commit(h,n):
    path=root/str(h)
    started=clock()
    with ThreadPoolExecutor(4) as pool:
        output=set(pool.map(lambda i:cmd(val,root,i,path,seat=i),range(4)))
    elapsed=clock()-started
    assert len(output)==1
    status=fields(output.pop())
    assert int(status['height'])==h and status['votes']=='4'
    for i in range(4):
        cert=root/f'val-{i}/blocks/{h}'
        with cert.open('rb') as f:
            assert f.read(19)==b'ARQ_LOCAL_COMMIT_V2'
            height,rnd,size=struct.unpack('<QQI',f.read(20))
            assert height==h and size==(path/'candidate.tx').stat().st_size
            f.seek(size,1)
            assert f.read(1)==bytes([4])
            f.seek(4*3312,1)
            assert f.read(1)==bytes([4])
    log(event='commit',height=h,n=n,elapsed=elapsed,root=status['root'],bytes=cert.stat().st_size,deadline=elapsed<=5)
    return elapsed,status['root']
def prepare(h):
    p=root/str(h);p.mkdir()
    (p/'participants').write_text('0 1 2 3')
    return p/'candidate.tx'
if not __debug__:raise RuntimeError()
sizes=list(map(int,sys.argv[1:]))
assert 1<=len(sizes)<=24 and all(4<=i<=10000 for i in sizes)
log(event='start',chain=chain,quota=Path('/sys/fs/cgroup'+Path('/proc/self/cgroup').read_text().strip().split('::')[1]+'/cpu.max').read_text().strip(),free=shutil.disk_usage('.').free)
assert shutil.disk_usage('.').free>20*1024**3
(root/'activation').rename(prepare(4))
commit(4,1)
# Generate and commit each new signed batch inside its own five-second slot.
signers=meta.get('signers',[meta['sender']])
assert len(signers) in (1,4) and all(n%len(signers)==0 for n in sizes)
keys=','.join(['net/sender.arqkey']+[f'net/sender{i}.arqkey' for i in range(1,len(signers))])
nonce=4//len(signers)
log(event='senders',count=len(signers))
def generate(path,nonce,h,n):
    start=clock()
    cmd('batch-load',keys,chain,meta['receiver'],nonce,h,n,path)
    return clock()-start
generate(Path('negative'),nonce,5,4)
bad=Path('bad')
raw=bytearray(Path('negative').read_bytes())
raw[-1]^=1
bad.write_bytes(raw)
try:cmd(val,'preview-batch',db(0),bad)
except RuntimeError as e:
    assert 'verification failed' in str(e),str(e)
    log(event='invalid_signature_rejected')
else:raise AssertionError('bad signature accepted')
del raw
epoch=clock()
for h,n in enumerate(sizes,5):
    target=epoch+(h-5)*5
    time.sleep(max(0,target-clock()))
    start=clock()
    if h==len(sizes)+4:
        # Keep an independent pre-commit snapshot for replay in a fresh process.
        spare=Path('spare')
        shutil.copytree(root/'public',spare/'public')
        shutil.copytree(db(3),spare/'val-3/db')
    path=prepare(h)
    sign_s=generate(path,nonce,h,n)
    nonce+=n//len(signers)
    preview=clock()
    proposed=fields(cmd(val,'preview-batch',db(0),path))
    preview_s=clock()-preview
    duration,blockroot=commit(h,n)
    assert proposed['root']==blockroot and int(proposed['height'])==h
    end=clock()
    log(event='slot',height=h,n=n,sign_s=sign_s,preview_s=preview_s,consensus_s=duration,total_s=end-start,
        start_s=start-epoch,end_s=end-epoch,deadline=end<=target+5)
    if end-target>12:raise RuntimeError('safety stop, more than seven seconds behind')
time.sleep(max(0,epoch+len(sizes)*5-clock()))
log(event='cadence',elapsed=clock()-epoch,tx=sum(sizes))
cert=root/f'val-0/blocks/{h}'
corrupt=bytearray(cert.read_bytes())
corrupt[-1]^=1
Path('corrupt').write_bytes(corrupt)
del corrupt
before=cmd('arq-node','status',spare/'val-3/db')
try:cmd(val,'replay-round',spare,3,'corrupt',path.parent)
except RuntimeError as e:
    assert cmd('arq-node','status',spare/'val-3/db')==before
    log(event='corrupt_certificate_rejected',error=str(e)[:120])
else:raise AssertionError('Corrupted archive accepted')
t=clock()
cmd(val,'replay-round',spare,3,cert,path.parent)
assert fields(cmd('arq-node','status',spare/'val-3/db'))['root']==blockroot
log(event='recovered',height=h,root=blockroot,elapsed=clock()-t)
def check(i):
    start=clock()
    result=fields(cmd(val,'audit-seat',root,i))
    assert int(result['certified_height'])==h
    for sender in signers:
        assert int(fields(cmd('arq-node','account',db(i),sender))['nonce'])==nonce
    assert int(fields(cmd('arq-node','account',db(i),meta['receiver']))['balance'])==sum(sizes)+(3 if len(signers)==1 else 0)
    log(event='audit',seat=i,root=result['root'],elapsed=clock()-start)
    return result['root']
with ThreadPoolExecutor(4) as pool:assert len(set(pool.map(check,range(4))))==1
log(event='done',transactions=sum(sizes),rounds=len(sizes),peak_bytes=int(Path('/sys/fs/cgroup'+Path('/proc/self/cgroup').read_text().strip().split('::')[1]+'/memory.peak').read_text()))

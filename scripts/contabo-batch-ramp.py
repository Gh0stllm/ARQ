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
    return elapsed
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
nonce=4
for h,n in enumerate(sizes,5):
    path=prepare(h)
    start=clock()
    cmd('batch-load',root/'sender.arqkey',chain,meta['receiver'],nonce,h,n,path)
    log(event='generate',height=h,n=n,elapsed=clock()-start,bytes=path.stat().st_size)
    nonce+=n
bad=Path('bad')
raw=bytearray((root/'5/candidate.tx').read_bytes())
raw[-1]^=1
bad.write_bytes(raw)
try:cmd(val,'preview-batch',db(0),bad)
except RuntimeError as e:
    assert 'verification failed' in str(e),str(e)
    log(event='invalid_signature_rejected')
else:raise AssertionError('bad signature accepted')
del raw
last=None
for h,n in enumerate(sizes,5):
    if last is not None:time.sleep(max(0,last+5-clock()))
    last=clock()
    elapsed=commit(h,n)
    if elapsed>12:raise RuntimeError('safety stop, round exceeded 12 seconds')
def check(i):
    start=clock()
    result=fields(cmd(val,'audit-seat',root,i))
    assert int(result['certified_height'])==h
    for who,field,expected in [('sender','nonce',nonce),('receiver','balance',nonce-1)]:
        assert int(fields(cmd('arq-node','account',db(i),meta[who]))[field])==expected
    log(event='audit',seat=i,root=result['root'],elapsed=clock()-start)
    return result['root']
with ThreadPoolExecutor(4) as pool:assert len(set(pool.map(check,range(4))))==1
log(event='done',transactions=sum(sizes),rounds=len(sizes),peak_bytes=int(Path('/sys/fs/cgroup'+Path('/proc/self/cgroup').read_text().strip().split('::')[1]+'/memory.peak').read_text()))

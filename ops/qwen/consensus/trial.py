"""Operate a single linear disposable ledger. Never fork or reuse a signed height."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib,json,os,struct,subprocess,sys,time
from manifest import WIDTH,SIZE,MODEL,RUNTIME


net=Path('net')
meta=json.loads((net/'fixture.json').read_text())
chain=meta['chain']
if not __debug__ or chain=='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f':
    raise RuntimeError('only disposable fixtures with assertions')
v='arq-local-validator'
base=Path('/opt/arq-qwen')
tag=b'ARQ_QWEN_STEP_2' if os.environ.get('ARQ_PORTABLE')=='1' else b'ARQ_QWEN_STEP_1'
clock=time.monotonic
def log(event,**kw):
    print(json.dumps(dict(event=event,ts=time.time(),**kw),separators=(',',':')),flush=True)
def blob(b):return struct.pack('<I',len(b))+b
def sha(b):return hashlib.sha3_256(b).hexdigest()
def db(i):return net/f'val-{i}/db'
def archive(i,h):return net/f'val-{i}/blocks/{h}'
def run(*args,seat=None,reject=False):
    r=subprocess.run(['./'+args[0],*map(str,args[1:])],text=True,capture_output=True,
                     env=dict(os.environ,CREDENTIALS_DIRECTORY='net/cat'+str(seat)),timeout=460)
    if reject:
        assert r.returncode>0 and 'Error:' in r.stderr and 'panic' not in r.stderr,r.stderr[:180]
        return r.stderr[:130].strip()
    if r.returncode:raise RuntimeError(r.stderr[:320])
    return dict(item.split('=',1) for item in r.stdout.split() if '=' in item)
def view(i=0):return run(v,'ai-view',db(i))
def account(address):return run('arq-node','account',db(0),address)
def parallel(fn):
    with ThreadPoolExecutor(4) as pool:return list(pool.map(fn,range(4)))
def check_tip():
    tips=parallel(view)
    assert all(s==tips[0] for s in tips)
    return tips[0]
def commit(h,body):
    rd=net/str(h)
    rd.mkdir()
    (rd/'participants').write_text('0 1 2 3')
    (rd/'candidate.tx').write_bytes(body)
    results=parallel(lambda i:run(v,net,i,rd,seat=i))
    row=results[0]
    assert all(r==row for r in results) and int(row['height'])==h and row['votes']=='4'
    for i in range(4):
        with archive(i,h).open('rb') as f:
            assert f.read(19)==b'ARQ_LOCAL_COMMIT_V2'
            hh,_,n=struct.unpack('<QQI',f.read(20))
            assert hh==h and n==len(body)
            f.seek(n,1)
            assert f.read(1)==b'\4'
            f.seek(4*3312,1)
            assert f.read(1)==b'\4' and len(f.read())==4*34622
    return row['root']
def sign(n,h,gas,*args):
    dest=Path('signed-'+str(n))
    run('arq-wallet','sign',net/'sender.arqkey',chain,meta['sender'],n,0,h,gas,1,dest,*args)
    return dest.read_bytes()
def pay(n,h,count):
    return b'ARQ_TRANSFER_BATCH_V1'+bytes([count])+b''.join(blob(sign(n+i,h,7000,'transfer',meta['receiver'],1)) for i in range(count))
def prefix(h,parent):
    return tag+bytes.fromhex(chain)+struct.pack('<Q',h)+bytes.fromhex(parent)
def check_file(path,digest):
    with path.open('rb') as f:
        assert hashlib.file_digest(f,'sha256').hexdigest()==digest
def audit(h,parent):
    def seat(i):
        result=run(v,'audit-seat',net,i)
        assert int(result['certified_height'])==h and result['root']==parent
        return result['root']
    start=clock()
    roots=parallel(seat)
    log('audit',height=h,roots=roots,seconds=clock()-start)
def wait_slot(epoch,i):
    target=epoch+i*5
    time.sleep(max(0,target-clock()))
    return clock(),time.time(),round(clock()-target,4)
def upload():
    check_file(base/'model.gguf',MODEL)
    log('start',chain=chain,roster=meta['roster'],model=MODEL)
    parent=commit(4,(net/'activation').read_bytes())
    n=4
    epoch=clock()
    with (base/'model.gguf').open('rb') as f:
        for index in range((SIZE+WIDTH-1)//WIDTH):
            start,stamp,drift=wait_slot(epoch,index)
            h=index+5
            chunk=f.read(WIDTH)
            body=prefix(h,parent)+bytes([2,index])+chunk+blob(pay(n,h,1))
            n+=1
            parent=commit(h,body)
            elapsed=clock()-start
            log('upload',height=h,started=stamp,drift=drift,seconds=elapsed,
                size=len(chunk),part=index,root=parent,votes=4,payments=1)
            if elapsed>5:epoch=clock()-index*5
        assert not f.read()
    assert check_tip()['parts']=='34'
    audit(h,parent)
    log('archived',height=h,bytes=SIZE,root=parent)
if __name__=='__main__':
    if sys.argv[1]=='upload':
        upload()
    elif sys.argv[1]=='stress':
        import stress
        stress.main()
    elif sys.argv[1]=='endurance':
        import endurance
        endurance.main()
    elif sys.argv[1]=='confirm':
        import endurance
        endurance.main(24)
    else:raise ValueError('unknown mode')

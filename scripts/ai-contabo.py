"""Disposable mixed-workload trial. All signers and funds belong to the fixture."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib,json,os,resource,shutil,struct,subprocess,sys,time

clock=time.monotonic
root=Path('net')
meta=json.loads((root/'fixture.json').read_text())
chain=meta['chain']
model='2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1'
val='arq-local-validator'
if not __debug__ or chain=='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f':
    raise RuntimeError('requires disposable network with assertions')
os.environ['ARQ_TRIAL_MODEL']='/opt/arq-chain/models/'+model+'.bin'
def log(event,**data):print(json.dumps(dict(event=event,**data)),flush=True)
def run(*args,seat=None,fail=False):
    env=dict(os.environ,CREDENTIALS_DIRECTORY='net/cat'+str(seat))
    p=subprocess.run(['./'+args[0],*map(str,args[1:])],capture_output=True,text=True,timeout=220,env=env)
    if fail:
        assert p.returncode>0 and 'Error:' in p.stderr and 'panic' not in p.stderr,p.stderr[:150]
        return p.stderr.strip()[:125]
    if p.returncode:raise RuntimeError(p.stderr[:320])
    return p.stdout.strip()
def fields(s):return dict(kv.split('=',1) for kv in s.split() if '=' in kv)
def db(i):return root/f'val-{i}/db'
def cert(i,h):return root/f'val-{i}/blocks/{h}'
def blob(b):return struct.pack('<I',len(b))+b
def sha(b):return hashlib.sha3_256(b).hexdigest()
def commit(h,body):
    path=root/str(h)
    path.mkdir()
    (path/'participants').write_text('0 1 2 3')
    (path/'candidate.tx').write_bytes(body)
    with ThreadPoolExecutor(4) as pool:
        rows=set(pool.map(lambda i:run(val,root,i,path,seat=i),range(4)))
    assert len(rows)==1
    row=fields(rows.pop())
    assert int(row['height'])==h and row['votes']=='4'
    for i in range(4):
        raw=cert(i,h).read_bytes()
        assert raw[:19]==b'ARQ_LOCAL_COMMIT_V2'
        hh,rnd,size=struct.unpack_from('<QQI',raw,19)
        assert hh==h and size==len(body) and body==raw[39:39+size]
        offset=39+size
        assert raw[offset]==4 and raw[offset+1+4*3312]==4
    return row['root']
if sys.argv[1]=='console':
    from ai_session import serve
    serve(root,meta,model,run,fields,db,commit,blob,sha,log)
    sys.exit()
fast = Path('fast-mode').exists()
chunk = 100 if fast else 20
domain = b'H1' if fast else b'V1'
nonce=4
def sign(h,gas,*args):
    global nonce
    p=Path('signed-'+str(nonce))
    run('arq-wallet','sign',root/'sender.arqkey',chain,meta['sender'],nonce,0,h,gas,1,p,*args)
    nonce+=1
    return p.read_bytes()
def prefix(h,parent):
    return b'ARQ_AI_STEP_'+domain+bytes.fromhex(chain)+struct.pack('<Q',h)+bytes.fromhex(parent)
def negative(label,raw):
    Path('invalid').write_bytes(raw)
    err=run(val,'preview-batch',db(0),'invalid',fail=True)
    log('rejected',test=label,error=err)
def audit(i):
    out=fields(run(val,'audit-seat',root,i))
    assert int(out['certified_height'])==h and out['root']==parent
    return out['root']

log('start',chain=chain,roster=meta['roster'],model=model)
parent=commit(4,(root/'activation').read_bytes())
cases=[[464,3139,286,4881,318],[7454,2402,257,640],[464,2003,286,9552,318,257,922,1643,284,466,257,1256]]
jobs=int(sys.argv[1])
assert 1<=jobs<=10
h=4
sent=0
times=[]
for j in range(jobs):
    prompt=cases[j%len(cases)]
    limit=200 if fast else 100
    done=[]
    for cursor in range(0,limit,chunk):
        h+=1
        if h==5:epoch=clock()
        target=epoch+(h-5)*5
        time.sleep(max(0,target-clock()))
        start=clock()
        pre=prefix(h,parent)
        if cursor==0:
            args=b'ARQ_AI_OPEN_'+domain+bytes([limit,len(prompt)])+struct.pack('<%dI'%len(prompt),*prompt)
            req=sign(h,100000+80000*(len(prompt)-1)+110000*limit,'call',model,0,args.hex())
            request=sha(req)
            op=b'\0'+blob(req)
        else:op=b'\1'+bytes.fromhex(request)+bytes([cursor])
        n=1+(h-5)%3
        payments=b'ARQ_TRANSFER_BATCH_V1'+bytes([n])+b''.join(blob(sign(h,7000,'transfer',meta['receiver'],1)) for _ in range(n))
        body=pre+op+blob(payments)
        if h==5:
            negative('bad request signature',pre+op[:-1]+bytes([op[-1]^1])+blob(payments))
            negative('bad payment signature',body[:-1]+bytes([body[-1]^1]))
            negative('trailing bytes',body+b'X')
        if h==6:
            negative('replayed height',prev)
            negative('wrong cursor',pre+op[:-1]+b'\0'+blob(payments))
            negative('wrong job',pre+b'\1'+bytes(32)+bytes([cursor])+blob(payments))
            negative('busy slot',pre+b'\0'+blob(req)+blob(payments))
            spare=Path('spare')
            shutil.copytree(root/'public',spare/'public')
            shutil.copytree(db(3),spare/'val-3/db')
            snap=spare/'val-3/db/snapshot'
            good=snap.read_bytes()
            snap.write_bytes(good[:-50]+bytes([good[-50]^1])+good[-49:])
            log('rejected',test='corrupt KV',error=run(val,'ai-view',snap.parent,fail=True))
            snap.write_bytes(good)
        ready=clock()
        parent=commit(h,body)
        end=clock()
        view=fields(run(val,'ai-view',db(0)))
        assert view['root']==parent and view['request']==request and int(view['height'])==h
        ids=list(map(int,view['tokens'].split(',')))
        assert ids[:cursor]==done and len(ids)==cursor+chunk
        assert (view['active']=='true')==(len(ids)<limit)
        assert int(view['kv_bytes'])==(0 if len(ids)==limit else 147456*(len(ids)+len(prompt)-1))
        if h==5: assert ids[:4]==[262,3139,286,262]
        sent+=n
        done=ids
        prev=body
        times.append(end-start)
        log('slot',height=h,job=request,prompt=prompt,offset=cursor,ids=ids[cursor:],payments=n,
            scores=view['scores'],root=parent,kv=int(view['kv_bytes']),start=start-epoch,
            prepare_s=ready-start,consensus_s=end-ready,elapsed_s=end-start,finish=end-epoch,
            deadline=end<=target+5,dual_votes=4,peak_child_kib=resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss)
        if end-target>12:raise RuntimeError('safety stop behind schedule')
        if h==6:recovery_root=parent
time.sleep(max(0,epoch+len(times)*5-clock()))
log('cadence',elapsed=clock()-epoch,slots=len(times),tokens=len(times)*chunk,transfers=sent)
for i in range(4):
    assert int(fields(run('arq-node','account',db(i),meta['receiver']))['balance'])==sent+3
    assert int(fields(run('arq-node','account',db(i),meta['sender']))['nonce'])==nonce
    assert fields(run(val,'ai-view',db(i)))==view
before=run(val,'ai-view',spare/'val-3/db')
raw=cert(0,6).read_bytes()
for label,offset in [('SLH-DSA',-1),('ML-DSA',-29793)]:
    bad=bytearray(raw);bad[offset]^=1
    Path('bad-cert').write_bytes(bad)
    log('rejected',test=label,error=run(val,'replay',spare,3,'bad-cert',fail=True))
    assert before==run(val,'ai-view',spare/'val-3/db')
run(val,'replay',spare,3,cert(0,6))
assert fields(run(val,'ai-view',spare/'val-3/db'))['root']==recovery_root
log('recovered',height=6,root=recovery_root)
start=clock()
with ThreadPoolExecutor(4) as pool:
    assert set(pool.map(audit,range(4)))=={parent}
log('audit',seats=4,height=h,root=parent,seconds=clock()-start)

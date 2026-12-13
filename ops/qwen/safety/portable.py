"""Guarded staging experiment. Never use a live ledger, keys or private prompts."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
import os, struct, subprocess, time, json
from trial import (run,clock,log,blob,sha,prefix,chain,net,meta,account,check_tip,sign,
                   pay,commit,wait_slot,db,parallel,audit,v,MODEL,tag)
from workers import reconstruct,stop
from gate import Gate,decode

if not __debug__ or tag!=b'ARQ_QWEN_STEP_2':
    raise RuntimeError('portable disposable chain required')

@contextmanager
def kernels():
    reconstruct()
    folder=Path('/tmp')/('workers'+str(time.monotonic_ns()))
    folder.mkdir(mode=0o700)
    os.environ['ARQ_KERNEL_DIR']=str(folder)
    children=[]
    try:
        for i in range(4):
            sock=folder/f'seat-{i}'
            p=subprocess.Popen(['./kernel','restored.gguf','serve',str(sock)])
            children.append(p)
            until=clock()+45
            while not sock.is_socket():
                if p.poll() is not None or clock()>until:
                    raise RuntimeError('kernel failed')
                time.sleep(.05)
        log('ready',workers=4)
        yield folder
    finally:
        for p in children:stop(p)

def preview(body,expected,deadline):
    path=Path('unsigned-candidate')
    path.write_bytes(body)
    def check(i):
        res=subprocess.run(['./'+v,'preview-batch',str(db(i)),str(path)],
                 env=dict(os.environ,ARQ_PREVIEW_SEAT=str(i)),text=True,capture_output=True,
                 timeout=max(.001,deadline-clock()),check=True)
        return dict(k.split('=',1) for k in res.stdout.split() if '=' in k)
    try:
        checks=parallel(check)
        if clock()>=deadline or any(a!=checks[0] for a in checks):
            return None
        r=checks[0]
        if r['tx']!=sha(body) or bytes.fromhex(r['output'])!=struct.pack('<20I',*expected):
            return None
        return r['root']
    except (subprocess.SubprocessError,ValueError,KeyError,OSError):
        return None

def test(folder):
    tip=check_tip()
    h0=int(tip['height'])
    assert h0==38 and tip['parts']=='34'
    nonce=int(account(meta['sender'])['nonce'])
    balance=int(account(meta['receiver'])['balance'])
    cases=[list(map(int,line.split()))[1:] for line in Path('inputs.txt').read_text().splitlines()]
    # A real deadline miss, then a corrupt result and a missing worker response.
    fault=[None]
    def compute(path,seat,ids,n):
        mode=fault[0]
        if seat==3 and mode=='unavailable':
            raise OSError('injected unavailable seat')
        result=decode(path,seat,ids,n)
        if seat==3 and mode=='disagreement':
            return ((result[0]+1)%151936,)+result[1:]
        return result
    gate=Gate(folder,compute)
    job=0
    generated=[]
    paid=0
    late=0
    ordinal=0
    start=clock()
    fault[0]='deadline'
    gate.prepare(cases[0],20)
    try:
        while job<len(cases):
            if ordinal>=60:raise RuntimeError('too many deferrals')
            begin,stamp,drift=wait_slot(start,ordinal)
            prompt=cases[job]
            height=h0+ordinal+1
            # No proposal, signing journal or height reservation before the decision.
            ids,decision=gate.select(prompt+generated,20,begin+(.001 if ordinal==0 else .40))
            if ordinal==0:assert decision=='deadline'
            if ordinal in (2,4):assert decision in ('deadline','disagreement','unavailable')
            if ids is not None:
                opening=not generated
                if opening:
                    args=b'ARQ_QWEN_OPEN_1'+bytes([120,len(prompt)])+struct.pack('<%dI'%len(prompt),*prompt)
                    fee=100000+80000*len(prompt)+110000*120
                    call=sign(nonce,height,fee,'call',MODEL,0,args.hex())
                    op=b'\0'+blob(call)
                else:
                    op=b'\1'+bytes.fromhex(tip['request'])+bytes([len(generated)])
                payments=pay(nonce+int(opening),height,3)
                body=prefix(height,tip['root'])+op+bytes([20])+blob(payments)
                root=preview(body,ids,begin+.65)
                if not root:
                    raise RuntimeError('no matching unsigned previews')
                nonce+=int(opening)
            else:
                # A separate payment-only batch is the only proposal for this height.
                body=pay(nonce,height,3)
            selected=clock()
            signed_root=commit(height,body)
            current=check_tip()
            assert current['root']==signed_root and int(current['height'])==height
            if ids is not None:
                assert root==signed_root
                generated+=list(ids)
                assert list(map(int,current['tokens'].split(',')))==generated
            else:
                assert current.get('tokens')==tip.get('tokens')
            tip=current
            nonce+=3
            paid+=3
            elapsed=clock()-begin
            late+=int(elapsed+drift>=5)
            log('slot',height=height,job=job,started=stamp,drift=drift,seconds=elapsed,
                decision=decision,selected=selected-begin,root=signed_root,output=ids or [],payments=3,votes=4)
            ordinal+=1
            if len(generated)==120:
                assert tip['active']=='false'
                job+=1
                generated=[]
                if job==len(cases):break
            if decision!='deadline':
                fault[0]={2:'disagreement',4:'unavailable'}.get(ordinal)
            gate.prepare(cases[job]+generated,20)
    finally:
        gate.close()
    assert int(account(meta['receiver'])['balance'])==balance+paid
    assert int(account(meta['sender'])['nonce'])==nonce
    return int(tip['height']),tip['root'],late,paid

log('start',chain=chain,model=MODEL)
with kernels() as folder:
    h,root,late,paid=test(folder)
with kernels():
    audit(h,root)
log('complete',height=h,root=root,late=late,paid=paid)

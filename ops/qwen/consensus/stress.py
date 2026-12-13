"""Time wall-clock slots from wallet signing through four local commits."""
from trial import (net,meta,v,sha,db,run,sign,pay,blob,prefix,commit,check_tip,account,
                   audit,wait_slot,clock,log,parallel,MODEL,chain,archive)
from workers import workers
from qwen_decode import decode
from pathlib import Path
import struct

SEED=[785,1156,5779,10250,5109,525]   # The first ten prime numbers are

def reject(label,body):
    path=Path('invalid')
    path.write_bytes(body)
    error=run(v,'preview-batch',db(0),path,reject=True)
    assert 'missing Qwen seat' not in error,error
    log('rejected',test=label,error=error)

class Trial:
    def __init__(self):
        self.tip=check_tip()
        self.nonce=int(account(meta['sender'])['nonce'])
        self.receiver=int(account(meta['receiver'])['balance'])
        self.paid=0
        self.samples=[]
        self.epoch=None
        self.slot=0
        self.job=None
    def reset(self):
        self.epoch=None
        self.slot=0
    def measure(self,label,count=0,prompt=None,limit=None,n=3):
        if self.epoch is None:self.epoch=clock()
        start,stamp,drift=wait_slot(self.epoch,self.slot)
        self.slot+=1
        h=int(self.tip['height'])+1
        pre=prefix(h,self.tip['root'])
        cursor=0
        if count:
            if prompt:
                assert self.tip.get('active')!='true'
                args=b'ARQ_QWEN_OPEN_1'+bytes([limit,len(prompt)])+struct.pack('<%dI'%len(prompt),*prompt)
                gas=100000+80000*len(prompt)+110000*limit
                req=sign(self.nonce,h,gas,'call',MODEL,0,args.hex())
                self.nonce+=1
                request=sha(req)
                op=b'\0'+blob(req)
                before=[]
            else:
                assert self.tip['active']=='true'
                request=self.tip['request']
                before=list(map(int,self.tip['tokens'].split(',')))
                cursor=len(before)
                op=b'\1'+bytes.fromhex(request)+bytes([cursor])
            pre+=op+bytes([count])
        payments=pay(self.nonce,h,n)
        body=pre+blob(payments) if count else payments
        self.nonce+=n
        signed=clock()
        parent=commit(h,body)
        elapsed=clock()-start
        new=check_tip()
        assert new['root']==parent and int(new['height'])==h
        self.paid+=n
        if count:
            ids=list(map(int,new['tokens'].split(',')))
            assert new['request']==request and ids[:cursor]==before and len(ids)==cursor+count
            assert (new['active']=='true')==(len(ids)<int(new['limit']))
            self.job=ids
        else:
            assert self.tip.get('tokens')==new.get('tokens')
        self.tip=new
        row=dict(phase=label,height=h,root=parent,started=stamp,drift=drift,
                 seconds=elapsed,sign_s=signed-start,payments=n,votes=4,count=count,
                 cursor=cursor,tx=sha(body),tokens=self.job[-count:] if count else [])
        self.samples.append(row)
        log('slot',**row)
        if elapsed>=5:self.reset()
        return elapsed
    def finish(self,size,phase):
        while self.tip.get('active')=='true':
            count=min(size,int(self.tip['limit'])-len(self.job))
            d=self.measure(phase,count)
            if d>4.65:size=max(1,int(size*.75))
    def check(self):
        h=int(self.tip['height'])
        assert int(account(meta['sender'])['nonce'])==self.nonce
        assert int(account(meta['receiver'])['balance'])==self.receiver+self.paid
        audit(h,self.tip['root'])

def negative(trial):
    h=int(trial.tip['height'])
    body=bytearray((net/str(h)/'candidate.tx').read_bytes())
    reject('old height',body)
    pre=prefix(h+1,trial.tip['root'])
    cut=len(pre)
    body[:cut]=pre
    reject('duplicate open',body)
    request=bytes.fromhex(trial.tip['request'])
    op=b'\1'+request
    cursor=len(trial.job)
    reject('wrong cursor',pre+op+bytes([cursor-1,1])+blob(b''))
    reject('wrong request',pre+b'\1'+bytes(32)+bytes([cursor,1])+blob(b''))
    reject('second archive',pre+b'\2\0')
    reject('bad payment',pre+op+bytes([cursor,1])+blob(b'ARQ_TRANSFER_BATCH_V1\x01\0\0\0\0'))
    assert trial.tip==check_tip()
    assert int(account(meta['sender'])['nonce'])==trial.nonce

def main():
    trial=Trial()
    assert trial.tip['parts']=='34' and trial.tip.get('active')!='true'
    log('start',height=int(trial.tip['height']),chain=chain,model=MODEL)
    with workers():
        start=clock()
        probe=parallel(lambda i:decode(i,SEED,4))
        assert probe==[[220,17,11,220]]*4,probe
        log('kernel',seconds=clock()-start,ids=probe[0])
        for i in range(4):trial.measure('payments',n=3)
        trial.measure('open',4,SEED,40)
        assert trial.job==probe[0]
        negative(trial)
        trial.measure('defer')
        log('checkpoint',height=int(trial.tip['height']),cursor=len(trial.job),root=trial.tip['root'])
    # Discard all KV state and reconstruct the verified GGUF from block bodies again.
    with workers():
        trial.reset()
        assert check_tip()==trial.tip
        trial.measure('restart',4)
        trial.finish(8,'resume')
        answer=trial.job.copy()
        # Verify the output against an uninterrupted decode on a different prefix history.
        decode(0,[1234],1)
        assert decode(0,SEED,40)==answer
        log('matched',ids=answer)
        trial.reset()
        safe=1
        elapsed=[]
        for n in [2,4,6,8,10,12,14,16,20,24,28,32,40,48,56,64]:
            args=([785],240) if n==2 else (None,None)
            if n!=2 and len(trial.job)+n>240:
                trial.finish(safe,'drain')
                args=([785],240)
            t=trial.measure('sweep',n,*args)
            elapsed.append((n,t))
            if t<=4.45:safe=n
            if t>=4.65:break
        trial.finish(safe,'drain')
        # Stress near the fastest measured level, with new jobs and sustained three-payment blocks.
        chosen=safe
        for attempt in range(4):
            trial.reset()
            total=min(240,chosen*12)

            for cursor in range(0,total,chosen):
                count=min(chosen,total-cursor)
                t=trial.measure('stress-'+str(attempt),count,*(([785+attempt],total) if not cursor else (None,None)))

                if t>4.75:break
            if trial.tip['active']=='false' and t<=4.75:break
            chosen=max(1,int(chosen*.75))
            trial.finish(chosen,'backoff')
        log('sweep',samples=elapsed,candidate=chosen)
    # A fresh set of local kernels must reproduce the signed ledger from genesis.
    with workers():
        trial.check()
    log('complete',height=int(trial.tip['height']),root=trial.tip['root'],payments=trial.paid,
        generated=sum(r['count'] for r in trial.samples),slots=len(trial.samples),
        late=sum(r['seconds']>=5 for r in trial.samples))

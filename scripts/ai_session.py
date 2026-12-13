"""Single disposable console session. No generic signing endpoint or caller-supplied transaction."""
import json,struct,sys,time,sqlite3
from pathlib import Path
from ai_budget import Budget,CAP

def serve(root,meta,model,run,fields,db,commit,blob,sha,log):
    fast=Path('fast-mode').exists()
    chunk=100 if fast else 20
    domain=b'H1' if fast else b'V1'
    opening=b'H2' if fast else domain
    chain=meta['chain']
    key=root/'sender1.arqkey'
    sponsor=meta['signers'][1]
    assert sponsor!=meta['sender'] and run('arq-wallet','address',key)==sponsor
    tips={run('arq-node','status',db(i)) for i in range(4)}
    assert len(tips)==1
    tip=fields(tips.pop())
    assert tip['chain']==chain
    h=int(tip['height'])
    assert h>=3
    if h==3:
        h=4
        parent=commit(h,(root/'activation').read_bytes())
    else:
        parent=tip['root']
        assert not (root/str(h+1)).exists(), 'Inspect interrupted consensus before signing'
        # Resume any fully committed intermediate checkpoint. Never issue a second charge.
        view=fields(run('arq-local-validator','ai-view',db(0)))
        while view.get('active')=='true':
            offset=len(view['tokens'].split(','))
            h+=1
            prefix=b'ARQ_AI_STEP_'+domain+bytes.fromhex(chain)+struct.pack('<Q',h)+bytes.fromhex(parent)
            parent=commit(h,prefix+b'\1'+bytes.fromhex(view['request'])+bytes([offset])+blob(b''))
            view=fields(run('arq-local-validator','ai-view',db(0)))
        assert view['root']==parent
    def account(i):return fields(run('arq-node','account',db(i),sponsor))
    budget=Budget(root/'sponsor.db')
    log('ready',chain=chain,sponsor=sponsor,cap=CAP,chunk=chunk,height=h,decoder=opening.decode())
    next_start=time.monotonic()
    for line in sys.stdin:
        try:
            req=json.loads(line)
            if req=={'ping':True}:
                log('pong')
                continue
            prompt,count,identity=req['prompt'],req['count'],req['request']
            if not isinstance(identity,str) or len(identity)!=32:raise ValueError()
            bytes.fromhex(identity)
            previous=account(0)
            from ai_budget import quote
            if int(previous['balance'])<quote(prompt,count,fast=fast):raise ValueError()
            fee=budget.reserve(identity,prompt,count,fast=fast)
        except (KeyError,ValueError,TypeError,sqlite3.IntegrityError):
            log('declined')
            continue
        args=b'ARQ_AI_OPEN_'+opening+bytes([count,len(prompt)])+struct.pack('<%dI'%len(prompt),*prompt)
        path=Path('open-'+identity)
        run('arq-wallet','sign',key,chain,sponsor,previous['nonce'],0,h+1,fee,1,path,'call',model,0,args.hex())
        raw=path.read_bytes()
        job=sha(raw)
        for offset in range(0,count,chunk):
            time.sleep(max(0,next_start-time.monotonic()))
            start=time.monotonic()
            next_start=start+5
            h+=1
            pre=b'ARQ_AI_STEP_'+domain+bytes.fromhex(chain)+struct.pack('<Q',h)+bytes.fromhex(parent)
            op=b'\x00'+blob(raw) if offset==0 else b'\x01'+bytes.fromhex(job)+bytes([offset])
            body=pre+op+blob(b'')
            parent=commit(h,body)
            if offset==0:
                for i in range(4):
                    a=account(i)
                    assert int(a['balance'])==int(previous['balance'])-fee and int(a['nonce'])==int(previous['nonce'])+1
                budget.confirm(identity)
            view=fields(run('arq-local-validator','ai-view',db(0)))
            assert view['root']==parent and view['request']==job
            tokens=list(map(int,view['tokens'].split(',')))
            assert len(tokens)==min(offset+chunk,count)
            log('slot',height=h,root=parent,job=job,offset=offset,ids=tokens[offset:],
                scores=view['scores'],fee=fee if offset==0 else 0,dual_votes=4,elapsed_s=time.monotonic()-start)
        assert view['active']=='false'
        log('complete',height=h,job=job)

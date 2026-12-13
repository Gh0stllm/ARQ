"""Disposable KYC-free committee experiment. See contabo-hybrid-trial.py for the shared fleet."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import shutil

def sha(*items):
    return hashlib.sha3_256(b''.join(items)).digest()

def benchmark(f):
    run, root, val, clock, log = f.run, f.root, f.val, f.clock, f.log
    assert not Path('mock-issuer').exists()
    # An independent application and replica per entrant. Never share any
    # incumbent signing journal with a standby.
    entries = {}
    for i in range(12):
        r = f.standby(i)
        if i:
            f.replica(r,i).rename(f.replica(r,0))
        f.copy_public(r)
        shutil.copytree(root/'genesis',f.db(r,0))
        info = f.fields(run(val,'hybrid-init',r,0,'-'))
        app = r/'signed.application'
        run(val,'hybrid-apply',r,0,app)
        assert f.fields(run(val,'hybrid-review',root,0,app))['candidate']==info['candidate']
        entries[info['candidate']] = (r,info,app.read_bytes())
    assert len(entries)==12
    names = sorted(entries)
    log('applicants',candidates=names)
    # Exercise the active signer before the draw. The replay copy has no keys.
    run(val,'hybrid-reveal',root,2,'early',reject='not reveal phase')
    log('rejected',test='early reveal')
    f.saved(Path('before'),2)
    keys=','.join(['net/sender.arqkey']+[f'net/sender{i}.arqkey' for i in (1,2,3)])
    winners, replicas = [], {}
    def size(h):
        return 1000 if h<13 else (f.size if h<=28 else f.peak)
    def generate(h,first):
        bus=root/str(h)
        bus.mkdir()
        run('batch-load',keys,f.chain,f.meta['receiver'],first,h,size(h),bus/'candidate.tx')
    def apply(h,bus):
        path=bus/'admission'
        draft=bus/'draft'
        if h<=8:
            start=(h-5)*3
            draft.write_bytes(bytes([3,3])+b''.join(entries[x][2] for x in names[start:start+3]))
        elif h in (9,10):
            def collect(i):
                out=bus/f'contribution-{i}'
                run(val,'hybrid-commit' if h==9 else 'hybrid-reveal',root,i,out)
                return out.read_bytes()
            pieces=f.parallel(f.seats,collect)
            draft.write_bytes(bytes([h-5])+b''.join(pieces))
            log('contributions',height=h,values=[x[:32].hex() for x in pieces])
        elif 13<=h<=28:
            seat=((h-5)//4)%4
            r=replicas[seat]
            proof=r/'seal'
            if h%4:
                info=f.fields(run(val,'hybrid-mine',r,seat,draft))
                draft.rename(path)
                if h%4==3:
                    run(val,'hybrid-seal',r,seat,proof,path)
                return info
            run(val,'hybrid-handoff',r,seat,draft,proof)
        else:
            draft.write_bytes(b'')
        draft.rename(path)
        return {}

    def assign():
        results=f.parallel(f.seats,lambda i:run(val,'hybrid-draw',root,i,'-'))
        assert len(set(results))==1
        data=f.fields(results[0])
        winners.extend(data['winners'].split(','))
        assert len(set(winners))==4 and set(winners)<=set(names)
        log('draw',winners=winners,seed=data['seed'],context=data['context'],agreed=4)
        for j,name in enumerate(winners):
            i=(j+2)%4
            r=entries[name][0]
            if i:f.replica(r,0).rename(f.replica(r,i))
            replicas[i]=r
        def sync(i):
            for height in range(1,11):
                f.replay(replicas[i],i,height)
        f.parallel(f.seats,sync)

    total=0
    nonce=1
    queued=None
    started=clock()
    with ThreadPoolExecutor(2) as pool:
        for h in range(5,31):
            target=started+(h-5)*5
            f.time.sleep(max(0,target-clock()))
            begin=clock()
            if h in (17,21,25,29):
                j=(h-17)//4
                i=(j+2)%4
                f.replica(root,i).rename(Path(f'retired-{i}'))
                f.replica(replicas.pop(i),i).rename(f.replica(root,i))
                f.promoted[i]=entries[winners[j]][1]['vote']
            if queued:queued.result()
            else:generate(h,nonce)
            job=pool.submit(apply,h,root/str(h))
            active=range(3) if h==29 else f.seats
            tip=f.commit(h,active)
            work=job.result()
            landed=clock()
            total+=size(h)
            nonce+=size(h)//4
            if h<30:queued=pool.submit(generate,h+1,nonce)
            if h==10:
                assign()
            elif replicas:
                roots=f.parallel(list(replicas),lambda i:f.replay(replicas[i],i,h))
                assert set(roots)=={tip}
            if h==29:assert f.replay(root,3,h)==tip
            elapsed=clock()-target
            log('slot',height=h,tx=size(h),root=tip,active=list(active),promoted=list(f.promoted),
                start_s=begin-started,landed_s=landed-target,synced_s=elapsed,deadline=landed<=target+5,work=work)
            if elapsed>12:raise RuntimeError('trial falling behind')
    f.time.sleep(max(0,started+130-clock()))
    log('cadence',tx=total,elapsed=clock()-started)
    def audit(i):
        row=f.fields(run(val,'audit-seat',root,i))
        assert row['root']==tip and row['certified_height']=='30'
        status=f.status(root,i)
        assert status['vote']==f.promoted[i]
        for addr in f.meta['signers']:
            assert int(f.fields(run('arq-node','account',f.db(root,i),addr))['nonce'])==nonce
        assert int(f.fields(run('arq-node','account',f.db(root,i),f.meta['receiver']))['balance'])==total
        log('audit',seat=i,vote=status['vote'],candidate=winners[(i+2)%4],root=tip)
    f.parallel(f.seats,audit)

    r=Path('before')
    def ticket(h):return (root/str(h)/'admission').read_bytes()
    def reject(label,reason,raw):
        Path('malformed').write_bytes(raw)
        run(val,'hybrid-check',r,2,'malformed',reject=reason)
        log('rejected',test=label)
    def flip(data):
        altered=bytearray(data)
        altered[-1]^=1
        return altered
    for h in range(5,31):
        if h==5:
            reject('duplicate candidate','duplicate application',bytes([3,2])+ticket(5)[2:18512]*2)
        if h==9:
            reject('forged commitment','verification',flip(ticket(h)))
            reject('late entrant','expected commitments',ticket(8))
        if h==10:
            reject('changed opening','invalid opening',flip(ticket(h)))
            reject('three openings','truncated encoding',ticket(h)[:-32])
            run(val,'hybrid-check',r,2,root/'11/admission')
            log('empty_fallback',height=h)
        if h==11:reject('reroll','draw already closed',ticket(10))
        if h==13:
            reject('out of turn','miner not selected',ticket(17))
            reject('premature handoff','invalid ticket tag',ticket(16))
        if h==16:
            reject('corrupt nominee proof','SLH-DSA',flip(ticket(h)))
            reject('wrong nominee','handoff mismatch',ticket(20))
        if h in (10,17,29):
            data=f.cert(h).read_bytes()
            last=len(ticket(h))+5
            damaged=bytearray(data)
            damaged[-last]^=1
            Path('broken').write_bytes(damaged)
            before=run('arq-node','status',f.db(r,2))
            run(val,'replay',r,2,'broken',reject='SLH-DSA')
            assert before==run('arq-node','status',f.db(r,2))
            log('rejected',test=f'corrupt certificate {h}')
        f.replay(r,2,h)
    assert f.fields(run('arq-node','status',f.db(r,2)))['root']==tip
    log('replayed',height=30,root=tip)
    log('done',peak_bytes=int((f.cgroup/'memory.peak').read_text()))

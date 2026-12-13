"""Verify a staged committee draw and compare exact concentration risk with repeated trials."""
import hashlib
import json
import math
from pathlib import Path
import sys

def sha(*chunks):
    return hashlib.sha3_256(b''.join(chunks)).digest()

def rank(seed,entries):
    return sorted(entries,key=lambda x:(sha(b'ARQ_DRAW_RANK_V1',seed,x),x))[:4]

def risk(count=100_000):
    # The entrant order here is fixed before any seed is generated.
    pool=[sha(b'ARQ_RISK_ENTRY',bytes([i])) for i in range(12)]
    outcomes={n:[0]*5 for n in (1,2,3,4,6)}
    for t in range(count):
        seed=sha(b'ARQ_RISK_SEED',t.to_bytes(8,'little'))
        picks=[pool.index(x) for x in rank(seed,pool)]
        for n,bins in outcomes.items():
            bins[sum(i<n for i in picks)]+=1
    rows=[]
    for n,bins in outcomes.items():
        probs=[math.comb(n,k)*math.comb(12-n,4-k)/math.comb(12,4) for k in range(5)]
        assert all(abs(actual/count-p)<.01 for actual,p in zip(bins,probs))
        rows.append(dict(entries=n,seat_counts=bins,at_least_two=sum(probs[2:]),at_least_three=sum(probs[3:])))
    print(json.dumps(dict(assumption='12 eligible keys, uniform draw without replacement, all winners qualify',
                          simulated_draws=count,results=rows),indent=2))

def check(path):
    records=[json.loads(line) for line in Path(path).read_text().splitlines()]
    def one(name):
        row,=[x for x in records if x['event']==name]
        return row
    config=one('start')
    draw=one('draw')
    def unhex(value):
        raw=bytes.fromhex(value)
        assert len(raw)==32 and raw.hex()==value
        return raw
    assert one('activated')['height']==4 and config['overlap'] is True
    assert all(4<=n<=10000 and n%4==0 for n in [config['size'],config['peak']])
    assert config['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    pool=[unhex(x) for x in one('applicants')['candidates']]
    assert len(pool)==12 and sorted(set(pool))==pool
    blocks={r['height']:r for r in records if r['event']=='slot'}
    assert [r['height'] for r in records if r['event']=='slot']==list(range(5,31))
    assert [r['height'] for r in records if r['event']=='contributions']==[9,10]
    context=sha(b'ARQ_DRAW_FREEZE_V1',unhex(config['chain']),(9).to_bytes(8,'little'),
                unhex(blocks[8]['root']),b''.join(pool))
    assert context.hex()==draw['context']
    messages={r['height']:list(map(unhex,r['values'])) for r in records if r['event']=='contributions'}
    assert len(messages[10])==4 and all(len(x)==32 for x in messages[10])
    assert messages[9]==[sha(b'ARQ_DRAW_COMMIT_V1',context,bytes([i]),secret) for i,secret in enumerate(messages[10])]
    seed=sha(b'ARQ_DRAW_SEED_V1',context,*messages[10])
    assert draw['seed']==seed.hex() and draw['agreed']==4
    winners=[x.hex() for x in rank(seed,pool)]
    assert draw['winners']==winners and len(set(winners))==4
    order=[2,3,0,1]
    wallets={}
    for h,b in blocks.items():
        unhex(b['root'])
        expected=1000 if h<=12 else config['size' if h<=28 else 'peak']
        assert b['tx']==expected
        assert b['active']==([0,1,2] if h==29 else [0,1,2,3])
        assert b['promoted']==order[:max(0,(h-13)//4)]
        assert b['start_s']>=(h-5)*5 and b['deadline']==(b['landed_s']<=5)
        assert 0<=b['start_s']-(h-5)*5<=b['landed_s']<=b['synced_s']<=12
        if h>5:assert b['start_s']>=(h-6)*5+blocks[h-1]['synced_s']-1e-6
        if 13<=h<=28 and h%4:
            job=b['work']
            assert int(job['height'])==h and int(job['seat'])==order[(h-13)//4]
            expected=sha(b'ARQ_HYBRID_JOB_V1',unhex(config['chain']),h.to_bytes(8,'little'),
                         unhex(blocks[h-1]['root']),unhex(winners[(h-13)//4]))
            assert expected.hex()==job['seed']
            wallet=unhex(job['address'])
            assert wallets.setdefault(int(job['seat']),wallet)==wallet
            nonce=int(job['nonce'])
            assert 0<=nonce<2**53
            proof=sha(('ARQ/WORK/TRIAL/1/'+job['seed']+'/'+job['address']+'/').encode(),nonce.to_bytes(8,'little'))
            assert int.from_bytes(proof[:2],'big')<8
        else:assert not b['work']
    assert len(set(wallets.values()))==4
    tip=blocks[30]['root']
    audits=[r for r in records if r['event']=='audit']
    assert len(audits)==4 and len({r['vote'] for r in audits})==4
    assert {r['seat']:r['candidate'] for r in audits}==dict(zip(order,winners))
    assert one('replayed')['height']==30
    assert {r['root'] for r in audits}=={tip}=={one('replayed')['root']}
    assert one('empty_fallback')['height']==10
    failed={r['test'] for r in records if r['event']=='rejected'}
    assert {'duplicate candidate','early reveal','forged commitment','late entrant','changed opening',
            'three openings','reroll','out of turn','premature handoff','corrupt nominee proof',
            'wrong nominee','corrupt certificate 10','corrupt certificate 17','corrupt certificate 29'}<=failed
    cadence=one('cadence')
    assert cadence['tx']==sum(b['tx'] for b in blocks.values()) and cadence['elapsed']>=130
    assert 0<one('done')['peak_bytes']<=4*1024**3
    missed=[h for h,b in blocks.items() if not b['deadline']]
    print(json.dumps(dict(**cadence,missed=missed,worst_s=max(b['landed_s'] for b in blocks.values()),
        latest_sync_s=max(b['synced_s'] for b in blocks.values()),
        late_sync=[h for h,b in blocks.items() if b['synced_s']>5],rejections=len(failed),seed=seed.hex())))
    if missed:raise SystemExit('Timing target missed')

if __name__=='__main__':
    if not __debug__ or len(sys.argv)!=2:raise SystemExit('Pass a log file or --risk with Python assertions enabled')
    if sys.argv[1]=='--risk':risk()
    else:check(sys.argv[1])

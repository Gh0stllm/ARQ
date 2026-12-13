"""Check consistency of the measurements. Cryptographic verification runs inside the trial."""
import json,sys
from pathlib import Path
if not __debug__ or len(sys.argv)!=2:raise SystemExit('Expected a JSONL trial report with Python assertions on')
events=[json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
def all_of(name):return [r for r in events if r['event']==name]
def only(name):
    one,=all_of(name)
    return one
spec=only('start')
assert spec['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
assert only('activated')['height']==4
blocks=all_of('block')
assert [b['height'] for b in blocks]==list(range(5,19))
standby=all_of('standby')
assert len({s['vote'] for s in standby})==2 and [s['seat'] for s in standby]==[0,1]
assert {s['seat']:s['vote'] for s in standby}=={s['seat']:s['vote'] for s in all_of('active_miner')}
assert len({b['root'] for b in blocks})==14
for i,b in enumerate(blocks):
    h=b['height']
    assert b['n']==spec['size' if h<=12 else 'peak']
    assert b['miners']==([0,1] if h>=13 else [0] if h>=9 else [])
    assert b['active']==([0,1,2] if h==17 else [0,1,2,3])
    if h<=12:
        seat=(h-5)//4
        if h%4:
            assert b['work']['address']==standby[seat]['wallet'] and int(b['work']['height'])==h
        else:
            assert int(b['work']['handoff'])==seat and int(b['work']['next_height'])==h+1
    else:assert not b['work']
    assert b['offset_s']>=5*i and b['deadline']==(b['landed_s']<=5)
    assert abs(b['offset_s']-5*i+b['prep_s']+b['commit_s']-b['landed_s'])<0.0001
    assert b['synced_s']>=b['landed_s']
tip=blocks[-1]['root']
assert {a['seat'] for a in all_of('audit')}==set(range(4))
assert {a['root'] for a in all_of('audit')}=={tip}=={only('replayed')['root']}
assert only('done')['peak_bytes']<=4*1024**3
cadence=only('cadence')
assert cadence['tx']==sum(b['n'] for b in blocks)
assert cadence['elapsed']>=70
rejected={r['test'] for r in all_of('rejected')}
assert {'premature vote','premature handoff','forged work','replayed share','duplicate identity',
        'invalid ML possession','invalid SLH possession','wrong successor','missing work window'}<=rejected
missed=[b['height'] for b in blocks if not b['deadline']]
print(json.dumps(dict(tx=cadence['tx'],elapsed_s=cadence['elapsed'],tps=cadence['tx']/cadence['elapsed'],
  missed=missed,max_landed_s=max(b['landed_s'] for b in blocks),max_sync_s=max(b['synced_s'] for b in blocks),
  rejections=len(rejected),peak_bytes=only('done')['peak_bytes'])))
if missed:raise SystemExit('Slot deadlines missed')

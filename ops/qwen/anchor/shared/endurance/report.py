"""Audit the longer trial and compare whole blocks before, during and after it."""
import json
import math
import statistics
from pathlib import Path
import sys

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parents[1]))
from build import verify_evidence
from merkle import batch, inputs, tree, path, verify


def read(filename):
    return [json.loads(line) for line in filename.read_bytes().splitlines()]


def stats(values):
    values = sorted(values)
    return dict(mean=round(statistics.mean(values),6),
                p95=round(values[math.ceil(.95*len(values))-1],6),
                maximum=round(values[-1],6))


def observations(rows):
    assert len(rows) % 2 == 0
    blocks = []
    for b,t in zip(rows[::2],rows[1::2]):
        assert b['event']=='block' and t['event']=='timing' and b['height']==t['height']
        assert b['votes']==len(t['committed'])==4
        assert b['height']>0 and t['transactions']>=0
        assert len(bytes.fromhex(b['root']))==len(bytes.fromhex(b['archive']))==32
        assert 0 <= b['published']-t['proposed'] < 4.85
        if blocks:
            prev = blocks[-1]
            assert b['height']==prev['height']+1
            assert abs(t['proposed']-prev['proposed']-b['interval']) < .00002
            assert abs(b['published']-prev['published']-b['gap']) < .00002
        assert 4.5 <= b['interval'] <= 5.5 and 0 < b['gap'] < 7
        blocks.append(dict(**b, proposed=t['proposed'],transactions=t['transactions'],
                           committed=max(t['committed'])))
    return blocks


def window(blocks):
    def spacing(key):
        return stats([b[key]-a[key] for a,b in zip(blocks,blocks[1:])])
    return dict(first=blocks[0]['height'],last=blocks[-1]['height'],blocks=len(blocks),
                transactions=sum(b['transactions'] for b in blocks),proposal=spacing('proposed'),
                publication=spacing('published'),last_commit=spacing('committed'),
                delay=stats([b['committed']-b['proposed'] for b in blocks]),
                by_count={str(n):stats([b['committed']-b['proposed'] for b in blocks
                                        if b['transactions']==n])
                          for n in sorted(set(b['transactions'] for b in blocks))})


def audit(rows):
    verify_evidence()
    first,last=rows[0],rows[-1]
    assert first['event']=='start' and last['event']=='audited' and last['seats']==4
    assert first['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    receipts=inputs()
    assert len(receipts)==28
    begin,finish=[r['unix'] for r in rows if r['event'] in ('timed_start','timed_end')]
    assert first['unix'] < begin < finish < last['unix'] and finish-begin >= 599.99
    blocks=[r for r in rows if r['event']=='block']
    assert [b['height'] for b in blocks]==list(range(6,126))
    assert last['height']==125 and last['root']==blocks[-1]['root']
    assert sum(b['n'] for b in blocks if b['kind']=='native')==last['native']==64974
    assert len(set(b['evm_hash'] for b in blocks if b['kind']!='native'))==last['evm']==4
    assert all(0<=b['preview_s']<=b['commit_s'] and b['deadline']==(b['commit_s']<=5) for b in blocks)
    invalid,=[r for r in rows if r['event']=='negative']
    assert invalid['rejected']==7 and invalid['payment_fallback']
    replay,=[r for r in rows if r['event']=='replay']
    assert replay['original_replayed'] and replay['altered_root_rejected']
    matches={r['height']:r for r in rows if r['event']=='matched'}
    assert len(matches)==last['anchors']==60
    shared,plain=[],[]
    paths=0
    for i in range(60):
        control,anchor=sorted(blocks[2*i:2*i+2],key=lambda r:r['extra'])
        assert control['extra']==0 and anchor['extra']==55
        assert all(control[k]==anchor[k] for k in ('n','kind','gas'))
        assert anchor['height']==6+i*2+i%2
        match=matches[anchor['height']]
        assert match['payment_digest']!=anchor['digest']
        assert match['gas']==anchor['gas'] and match['root']==anchor['root']
        leaves=batch(i,receipts)
        payload,levels=tree(leaves)
        assert payload.hex()==anchor['payload'] and anchor['count']==len(leaves)
        for j,r in enumerate(leaves):
            assert verify(payload,r,j,path(levels,j))
        paths+=len(leaves)
        shared.append(anchor['commit_s'])
        plain.append(control['commit_s'])
    assert paths==last['paths']==590028
    return dict(seconds=finish-begin,blocks=len(blocks),pairs=len(shared),paths=paths,
                payments=last['native']+last['evm'],misses=sum(not b['deadline'] for b in blocks),
                plain=stats(plain),shared=stats(shared),
                paired_difference=stats([a-b for a,b in zip(shared,plain)]))


def compare_slots(trial,observed):
    # Associate a live proposal only with a nearly simultaneous scheduled
    # staging slot. Never fill gaps or reuse a mainnet block.
    start,=[r['unix'] for r in trial if r['event']=='timed_start']
    timed=[r for r in trial if r['event']=='block']
    assert len(timed)==120
    controls,anchors,diffs=[],[],[]
    skew=[]
    used=set()
    for j in range(0,len(timed),2):
        delays={}
        for b in timed[j:j+2]:
            target=start+5*(b['height']-6)
            nearby=[r for r in observed if abs(r['proposed']-target)<1]
            if len(nearby)!=1:
                continue
            r=nearby[0]
            assert r['height'] not in used
            used.add(r['height'])
            skew.append(abs(r['proposed']-target))
            delays[b['extra']]=r['committed']-r['proposed']
        if set(delays)=={0,55}:
            controls.append(delays[0])
            anchors.append(delays[55])
            diffs.append(delays[55]-delays[0])
    if not diffs:
        return {'matched_pairs':0}
    return dict(matched_pairs=len(diffs),max_start_difference=max(skew),plain=stats(controls),
                shared=stats(anchors),paired_difference=stats(diffs),positive=sum(d>0 for d in diffs))


def report(folder):
    if not __debug__:
        raise RuntimeError('assertions required')
    trial=read(folder/'trial.jsonl')
    files=[folder/'mainnet.jsonl'] if (folder/'mainnet.jsonl').exists() else sorted(folder.glob('mainnet-*.jsonl'))
    blocks=observations([row for file in files for row in read(file)])
    lo,hi=trial[0]['unix'],trial[-1]['unix']
    pre=[b for b in blocks if b['published']<=lo]
    during=[b for b in blocks if lo<=b['proposed'] and b['published']<=hi]
    after=[b for b in blocks if b['proposed']>=hi]
    assert len(pre)>=30 and len(during)>=119 and len(after)>=20
    assert pre[-1]['height']==trial[0]['guard'] and after[0]['height']>trial[-1]['guard']
    assert all(blocks[0]['height']<=r['guard']<=blocks[-1]['height'] for r in trial if 'guard' in r)
    return dict(trial=audit(trial),before=window(pre),during=window(during),after=window(after),
                mainnet_by_trial_slot=compare_slots(trial,during))


if __name__=='__main__':
    print(json.dumps(report(Path(sys.argv[1]) if len(sys.argv)>1 else here), indent=2))

"""Validate the recorded trial report against the public receipt hashes."""
import json
from pathlib import Path
from statistics import mean
import sys
import merkle
from build import verify_evidence


def read(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def check(folder):
    if not __debug__:
        raise RuntimeError('assertions required')
    verify_evidence()
    trial = read(folder/'trial.jsonl')
    start, end = trial[0], trial[-1]
    assert start['event'] == 'start' and end['event'] == 'audited' and end['seats'] == 4
    assert {x['signature'] for x in trial if x['event']=='rejected'} == {'ML-DSA-87','SLH-DSA-SHAKE-256s'}
    slots = [x for x in trial if x['event']=='slot']
    assert [x['height'] for x in slots] == list(range(6,19))
    assert slots[-1]['root'] == end['root'] and end['height'] == 18
    assert sum(x['payments'] for x in slots) == end['payments'] == 7208
    anchored = [x for x in slots if 'tx' in x]
    assert len(anchored) == end['anchors'] == len(set(x['tx'] for x in anchored)) == 7
    receipts = merkle.inputs()
    assert len(receipts) == 28
    for i, row in enumerate(anchored):
        roots = merkle.batch(i, receipts)
        payload, levels = merkle.tree(roots)
        assert row['paths'] == len(roots) and row['calldata'] == '0x'+payload.hex()
        for j,r in enumerate(roots):
            assert merkle.verify(payload,r,j,merkle.path(levels,j))
    print('Verified paths',sum(x['paths'] for x in anchored))
    print('Payment count, baseline seconds, anchored seconds, difference')
    for n in (1,3,100,500,1000,2000):
        pair = sorted((x for x in slots if x['payments']==n),key=lambda x:'tx' in x)
        a,b = pair
        assert 'tx' not in a and 'tx' in b
        print(n,*[round(x,4) for x in (a['ready_s'],b['ready_s'],b['ready_s']-a['ready_s'])])
    print('Worst ready time, deadline misses',max(x['ready_s'] for x in slots),sum(x['ready_s']>5 for x in slots))
    records = read(folder/'mainnet.jsonl')
    blocks = records[::2]
    assert len(records)==2*len(blocks)
    for b,t in zip(blocks,records[1::2]):
        assert b['event']=='block' and t['event']=='timing' and b['height']==t['height']
        assert b['votes']==len(t['committed'])==4
        b.update(t)
    assert [b['height'] for b in blocks]==list(range(blocks[0]['height'],blocks[-1]['height']+1))
    assert blocks[0]['height'] < start['guard'] and blocks[-1]['height'] >= end['guard']
    for label,lo,hi in [('before',0,start['unix']),('during',start['unix'],end['unix'])]:
        rows = [b for b in blocks if lo <= b['proposed'] and b['published'] <= hi]
        print(label,rows[0]['height'],rows[-1]['height'],len(rows),'blocks',sum(r['transactions'] for r in rows),'transactions')
        for name,fn in [('proposal',lambda x:x['proposed']),('last commit',lambda x:max(x['committed'])),
                        ('published',lambda x:x['published'])]:
            intervals = [fn(b)-fn(a) for a,b in zip(rows,rows[1:])]
            print(name,'mean/max',round(mean(intervals),5),round(max(intervals),5))
        delays = [max(b['committed'])-b['proposed'] for b in rows]
        print('commit latency mean/max',round(mean(delays),5),round(max(delays),5))


if __name__ == '__main__':
    check(Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).parent)

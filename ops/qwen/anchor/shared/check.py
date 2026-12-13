"""Recheck AI signatures, inclusion paths, matched states and observed timings."""
from pathlib import Path
from statistics import mean
import json
import sys

here = Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent))
from attach import EXTRA
from build import verify_evidence
from merkle import batch, inputs, tree, path, verify


def read(filename):
    return [json.loads(line) for line in filename.read_bytes().splitlines()]


def main(folder):
    if not __debug__:
        raise RuntimeError('assertions required')
    verify_evidence()
    receipts = inputs()
    assert len(receipts) == 28
    data = read(folder/'trial.jsonl')
    start,end = data[0],data[-1]
    assert start['event']=='start' and end['event']=='audited' and end['seats']==4
    blocks = [b for b in data if b['event']=='block']
    assert [b['height'] for b in blocks]==list(range(6,22))
    assert end['height']==21 and end['root']==blocks[-1]['root']
    assert sum(b['n'] for b in blocks if b['kind']=='native')==end['native']==28014
    assert len({b['evm_hash'] for b in blocks if b['kind']!='native'})==end['evm']==4
    assert all(b['deadline']==(b['commit_s']<=5) for b in blocks)
    assert all(0 <= b['preview_s'] <= b['commit_s'] for b in blocks)
    negative, = [b for b in data if b['event']=='negative']
    assert negative['rejected']==7 and negative['payment_fallback']
    replay, = [b for b in data if b['event']=='replay']
    assert replay['altered_root_rejected'] and replay['original_replayed']
    matched = {b['height']:b for b in data if b['event']=='matched'}
    assert len(matched)==end['anchors']==8
    durations,controls = [],[]
    paths = 0
    for i in range(8):
        plain,shared = sorted(blocks[2*i:2*i+2],key=lambda b:b['extra'])
        assert plain['extra']==0 and shared['extra']==EXTRA
        assert all(plain[field]==shared[field] for field in ['n','kind','gas'])
        check = matched[shared['height']]
        assert check['root']==shared['root'] and check['gas']==shared['gas']
        assert check['payment_digest']!=shared['digest']
        roots = batch(i,receipts)
        payload,levels = tree(roots)
        assert payload.hex()==shared['payload'] and len(roots)==shared['count']
        for j,leaf in enumerate(roots):
            assert verify(payload,leaf,j,path(levels,j))
        paths += len(roots)
        controls.append(plain['commit_s'])
        durations.append(shared['commit_s'])
        print(shared['kind'],shared['n'], 'plain %.4f shared %.4f' % (controls[-1],durations[-1]))
    assert paths == end['paths'] == 70028
    print('Paths', paths, 'mean plain/shared',mean(controls),mean(durations),
          'max shared',max(durations),'missed',sum(not b['deadline'] for b in blocks))
    rows = read(folder/'mainnet.jsonl')
    observed = rows[::2]
    assert len(rows)==2*len(observed)
    assert [b['height'] for b in observed]==list(range(observed[0]['height'],observed[-1]['height']+1))
    assert observed[0]['height'] < start['guard'] and observed[-1]['height'] >= end['guard']
    for b,t in zip(observed,rows[1::2]):
        assert b['event']=='block' and t['event']=='timing' and b['height']==t['height']
        assert b['votes']==len(t['committed'])==4
        b.update(t)
    for label,lo,hi in [('before',0,start['unix']),('during',start['unix'],end['unix'])]:
        sample = [b for b in observed if lo<=b['proposed'] and b['published']<=hi]
        print(label,sample[0]['height'],sample[-1]['height'],len(sample),'blocks',sum(b['transactions'] for b in sample),'tx')
        for name,fn in [('proposal',lambda b:b['proposed']),('publication',lambda b:b['published']),
                        ('last commit',lambda b:max(b['committed']))]:
            diffs = [fn(b)-fn(a) for a,b in zip(sample,sample[1:])]
            print(name,'mean %.5f max %.5f' % (mean(diffs),max(diffs)))
        latencies = [max(b['committed'])-b['proposed'] for b in sample]
        print('commit latency mean %.5f max %.5f' % (mean(latencies),max(latencies)))


if __name__=='__main__':
    main(Path(sys.argv[1]) if len(sys.argv)>1 else here)

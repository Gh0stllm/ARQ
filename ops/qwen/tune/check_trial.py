"""Check staging and contemporaneous mainnet reports. No keys or network required."""
from collections import Counter
import hashlib
import json
import math
import sys
from statistics import mean
from pathlib import Path

HERE = Path(__file__).resolve().parent
CASES = ('guard_eth','alias','inbound','destroy','g_planet')


def timing(rows):
    work = sorted(r['seconds']+r['drift'] for r in rows)
    starts = [r['started'] for r in rows]
    return dict(count=len(work), mean=mean(work), p95=work[math.ceil(.95*len(work))-1], worst=max(work),
                missed=sum(x>=5 for x in work), payments=sum(r['payments'] for r in rows),
                mean_interval=mean(b-a for a,b in zip(starts,starts[1:])))


def check(revision='v2'):
    if revision not in ('v2','v3','v4','v5','v51','v52','v53','v55','v57'):
        raise ValueError(revision)
    folder = HERE if revision=='v2' else HERE/revision
    E = folder/'evidence'
    def read(name):
        return list(map(json.loads,(E/(name+'.jsonl')).read_text().splitlines()))
    if not __debug__:
        raise RuntimeError('run without -O')
    manifest = json.loads((folder/'candidate/manifest.json').read_text())
    model = manifest['model']
    uploaded, events = read('upload'), read('slots')
    assert events[0]['chain'] == uploaded[0]['chain'] != '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    assert events[0]['model'] == uploaded[0]['model'] == model
    parts = [r for r in uploaded if r['event']=='upload']
    assert [r['part'] for r in parts] == list(range(34))
    assert sum(r['size'] for r in parts) == manifest['bytes']
    assert uploaded[-1]['event']=='archived' and uploaded[-2]['roots']==[parts[-1]['root']]*4
    restored = [r for r in events if r['event']=='reconstructed']
    assert len(restored)==2 and all(r['model']==model and r['bytes']==manifest['bytes'] for r in restored)
    assert [r['workers'] for r in events if r['event']=='ready']==[4,4]
    slots = [r for r in events if r['event']=='slot']
    assert all(row['votes']==4 and row['height']==h for h,row in enumerate(parts+slots,5))
    assert all(r['payments']==3 and len(r['output'])==(20 if r['decision']=='ready' else 0) for r in slots)
    decisions = Counter(r['decision'] for r in slots)
    assert all(decisions[k] for k in ('deadline','disagreement','unavailable'))
    assert decisions['ready']==30 and events[-1]['event']=='complete'
    assert events[-2]['roots']==[slots[-1]['root']]*4
    assert events[-1]['late']==timing(slots)['missed'] and events[-1]['paid']==3*len(slots)
    mac = read('mac-full')
    answers = {r['case']:r for r in read('portable' if revision in ('v51','v52','v53','v55','v57') else 'second' if revision=='v2' else 'probes')}
    cases=CASES if revision!='v2' else ('mode','privacy','security','deposit','return')
    if revision=='v51':
        from v51.package_trial import CASES as targeted
        cases=tuple('v5/check/'+case for case in targeted)
    if revision=='v52':
        from v52.package_fees import CASES as cases
    if revision=='v53':
        from v53.package_wallet import CASES as cases
    if revision=='v55':
        from v55.package_combined import CASES as cases
    if revision=='v57':
        from v57.package_wallet import CASES as cases
    for job,name in enumerate(cases):
        output = [t for r in slots if r['job']==job for t in r['output']]
        assert len(output)==120 and output==mac[job]['tokens']
        prefix = answers[name]['output']
        assert output[:len(prefix)]==prefix
    main = read('guard')
    assert main[0]['published'] <= uploaded[0]['ts'] and main[-1]['published'] >= events[-1]['ts']
    assert all(r['height']==main[0]['height']+i and r['votes']==4 for i,r in enumerate(main))
    intervals = [r['interval'] for r in main]
    assert all(4.5 <= r['interval'] <= 5.5 and 0 <= r['lag'] < 4.85 and 0 < r['gap'] < 7 for r in main)
    assert all(r['seconds']>=0 and 0<=r['drift'] for r in parts+slots)
    assert all(r['model']==model for r in answers.values())
    assert all(len(x['tokens'])==120 for x in mac)
    return dict(model=model, archive=timing(parts), inference=timing(slots), decisions=decisions,
                replay_seconds=events[-2]['seconds'], root=events[-1]['root'],
                mainnet=dict(blocks=len(main),first=main[0]['height'],last=main[-1]['height'],
                             mean=mean(intervals),shortest=min(intervals),longest=max(intervals)),
                records_sha256=hashlib.sha256((E/'certificates.bin').read_bytes()).hexdigest())


if __name__=='__main__':
    print(json.dumps(check(*sys.argv[1:]),indent=2))

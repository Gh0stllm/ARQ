"""Check measurement coverage and summarize. Cryptographic replay runs separately on the host."""
import json
import math
from pathlib import Path
import statistics
import sys
from manifest import SIZE, MODEL

if not __debug__:
    raise RuntimeError('requires assertions')


def read(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line]


def metrics(seq):
    x = sorted(seq)
    return dict(n=len(x), mean=round(statistics.mean(x), 4),
                p95=round(x[math.ceil(len(x)*.95)-1], 4), max=round(x[-1], 4))


def outputs(data):
    prompts = next(row['prompts'] for row in data if row['event']=='workload')
    answers = {}
    pending = None
    for row in data:
        if row['event']=='slot' and row['phase']=='prefill':
            assert pending is None and row['cursor']==0
            pending = list(row['tokens'])
        elif row['event']=='slot' and row['phase']=='continue':
            assert pending is not None and row['cursor']==len(pending)
            pending.extend(row['tokens'])
        elif row['event']=='job':
            assert pending is not None and len(pending)==row['count']
            key = tuple(prompts[row['index']])
            assert key not in answers
            answers[key] = pending
            pending = None
    assert pending is None
    return answers


def check_schedule(data, initial):
    # Recompute each admission and backoff decision from the raw slot durations.
    budget = initial
    prompts = next(r['prompts'] for r in data if r['event']=='workload')
    index = remaining = 0
    for row in data:
        event = row['event']
        if event=='deferred':
            assert remaining==0 and row['index']==index and len(prompts[index])>=budget
            index += 1
        elif event=='slot' and row['phase']!='payments':
            if row['phase']=='prefill':
                assert remaining==0
                count = budget-len(prompts[index])
                assert count>0
                remaining = count+6*budget
            else:
                assert row['phase']=='continue' and remaining>0
                count = min(budget, remaining)
            assert row['count']==count
            remaining -= count
            if row['seconds']>4.65:
                budget = max(8,budget-4)
        elif event=='job':
            assert remaining==0 and row['index']==index and row['budget']==budget
            index += 1
    assert index==len(prompts)==5 and remaining==0


def summarize(base):
    runs = {name: read(base/(name+'.jsonl')) for name in ('upload', 'sweep', 'endurance', 'confirm')}
    upload = runs['upload']
    chunks = [x for x in upload if x['event']=='upload']
    assert [x['part'] for x in chunks] == list(range(34))
    assert sum(x['size'] for x in chunks)==SIZE
    assert upload[-1]['event']=='archived' and upload[-1]['height']==38
    previous = 4
    total = paid = 0
    for name, data in runs.items():
        assert data[0]['chain']==upload[0]['chain'] and data[0]['model']==MODEL
        end = data[-1]
        checks = [x for x in data if x['event']=='audit']
        assert checks[-1]['roots']==[end['root']]*4 and checks[-1]['height']==end['height']
        slots = [x for x in data if x['event'] in ('slot', 'upload')]
        assert [x['height'] for x in slots]==list(range(previous+1, end['height']+1))
        assert slots[-1]['root']==end['root']
        assert all(x['votes']==4 and x['payments']==(1 if name=='upload' else 3) for x in slots)
        assert all(0<x['seconds']<=x['ts']-x['started']+.001 for x in slots)
        paid += sum(x['payments'] for x in slots)
        late = [x['height'] for x in slots if x['seconds']>=5]
        print(name, metrics(x['seconds'] for x in slots), 'late heights', late,
              'audit seconds', round(checks[-1]['seconds'], 3))
        if name!='upload':
            assert data[0]['height']==previous and end['event']=='complete'
            assert sum(x['count'] for x in slots)==end['generated']
            assert sum(x['payments'] for x in slots)==end['payments']
            assert len(late)==end['late'] and len(slots)==end['slots']
            total += end['generated']
            for x in slots:
                assert x['count']==len(x['tokens'])
                assert all(0<=t<151936 for t in x['tokens'])
        previous = end['height']
        if name=='sweep':
            assert len({x['test'] for x in data if x['event']=='rejected'})>=6
            confirmed = [t for x in slots if x['phase'] in ('open','restart','resume') for t in x['tokens']]
            assert len(confirmed)==40 and any(x['event']=='matched' and x['ids']==confirmed for x in data)
        if name in ('endurance','confirm'):
            check_schedule(data, 32 if name=='endurance' else 24)
            jobs = [x for x in data if x['event'] in ('job','deferred')]
            assert [x['index'] for x in jobs]==list(range(5))
            assert sum(x.get('count',0) for x in jobs)==end['generated']
            starts = [x['started'] for x in slots]
            print(name, 'start intervals', metrics(b-a for a,b in zip(starts,starts[1:])))
            print(name, 'opened', sum(x['phase']=='prefill' for x in slots), 'generated', end['generated'])
        for n in sorted({x.get('count',0) for x in slots}):
            part = [x['seconds'] for x in slots if x.get('count')==n]
            if part:
                print(name, n, 'output tokens', metrics(part), 'late', sum(t>=5 for t in part))
    all_slots = [r for data in runs.values() for r in data if r['event']=='slot']
    for n in sorted({r['count'] for r in all_slots if r['count']>=20}):
        times = [r['seconds'] for r in all_slots if r['count']==n]
        print('pooled', n, metrics(times), 'late', sum(t>=5 for t in times))
    reference = outputs(runs['endurance'])
    repeats = outputs(runs['confirm'])
    compared = 0
    for key, tokens in repeats.items():
        common = min(len(tokens),len(reference[key]))
        assert tokens[:common]==reference[key][:common], 'different output after re-slicing'
        compared += common
    print('repeat prompts', len(repeats), 'matching prefix tokens', compared)
    print('total generated', total, 'total payments', paid)
    block = read(base/'mainnet-1.jsonl') + read(base/'mainnet-2.jsonl')
    assert [b['height'] for b in block]==list(range(block[0]['height'],block[-1]['height']+1))
    assert all(b['votes']==4 and 4.5<=b['interval']<=5.5 and 0<b['gap']<7
               and 0<=b['published']-b['proposed']<4.85 for b in block)
    assert block[0]['published']<upload[0]['ts'] and block[-1]['proposed']>runs['confirm'][-1]['ts']
    for a,b in zip(block,block[1:]):
        assert abs(b['proposed']-a['proposed']-b['interval'])<.00001
        assert abs(b['published']-a['published']-b['gap'])<.00001

    def stats(label,left,right):
        frame = [b for b in block if left<=b['proposed'] and b['published']<=right]
        assert frame
        print(label,frame[0]['height'],frame[-1]['height'],'interval',metrics(b['interval'] for b in frame),
              'publication lag',metrics(b['published']-b['proposed'] for b in frame),
              'publication gaps',metrics(b['gap'] for b in frame))
    stats('baseline',0,upload[0]['ts'])
    for name, data in runs.items():
        stats(name,data[0]['ts'],data[-1]['ts'])
    stats('overall test window',upload[0]['ts'],runs['confirm'][-1]['ts'])


if __name__=='__main__':
    summarize(Path(sys.argv[1]))

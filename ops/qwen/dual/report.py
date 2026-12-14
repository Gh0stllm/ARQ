"""Check log structure against the last four-model report. Replay happens in the validators."""
import json,sys,math,statistics,re
from pathlib import Path
here=Path(__file__).resolve().parent
previous=json.loads((here.parent/'compare/results.json').read_text())
def digest(x):
    assert isinstance(x,str) and re.fullmatch('[0-9a-f]{64}',x)
    return x

def check(rows,i,baseline=None):
    if not __debug__:raise ValueError("enable assertions")
    base=previous[i]
    ahead=baseline is not None
    h=baseline['final_height'] if ahead else 90
    assert h in (90,108,126)
    parent=dict(height=h,root=baseline['final_root']) if ahead else base['series']
    expected=['original','reconstructed','audit']+(['request']+['slot']*6)*3+['answer']*3+['committed','reconstructed','audit','verified']
    if ahead:
        expected.remove('audit')
        expected.insert(-4,'work')
    assert [r['event'] for r in rows]==expected
    start=rows[0]
    assert start['idx']==i and start['chain']==base['chain']
    assert start['root']==parent['root'] and start['height']==parent['height']==h
    assert start['sha']==base['sha256']==rows[-1]['sha']
    for r in (rows[1],rows[-3]):
        assert r['model']==start['sha'] and r['bytes']==base['bytes']
    def audit(a,tip):
        assert a['roots']==[digest(tip['root'])]*4 and a['height']==tip['height']
    if not ahead:audit(rows[2],start)
    slots=[s for s in rows if s['event']=='slot']
    assert len({digest(s['tx']) for s in slots})==18
    assert len({digest(s['root']) for s in slots})==18
    for j,r in enumerate(slots):
        assert r['height']==h+1+j and r['cursor']==(j%6)*20
        assert r['phase']==('resume' if j%6 else 'open')
        assert r['votes']==4 and r['payments']==3 and r['count']==len(r['tokens'])==20
        assert all(type(x) is int and 0<=x<(262208 if i==2 else 200064) for x in r['tokens'])
        assert math.isfinite(r['seconds']) and 0<r['seconds'] and r['started']>0
    for r in [rows[-4],rows[-1]]:
        assert r['root']==slots[-1]['root'] and r['height']==h+18
    assert rows[-4]['paid']==54
    audit(rows[-2],rows[-1])
    gaps=[b['started']-a['started'] for a,b in zip(slots,slots[1:])]
    assert all(math.isfinite(x) and x>0 for x in gaps)
    times=[s['seconds'] for s in slots]
    runs=[]
    for j in range(3):
        question=rows[3-int(ahead)+j*7]
        answer=rows[-7-int(ahead)+j]
        assert question['index']==j==answer['index']
        runs.append(dict(question=question['question'],input_ids=question['ids'],request=digest(answer['request']),
                         response=answer['answer'],first_height=h+1+6*j,last_height=h+6+6*j))
    assert len({r['request'] for r in runs})==3
    details={}
    if ahead:
        assert start.get('head_start',0)==(1.55 if h==126 else 0)
        seats=rows[-5]['seats']
        assert len(seats)==4 and all(len(a)==18 for a in seats)
        for a in seats:
            for j,(step,hit,work,wait) in enumerate(a):
                assert step==1+j%6 and hit==(j%6!=0)
                assert all(math.isfinite(x) and x>=0 for x in (work,wait))
        assert [s['tokens'] for s in slots]==[s['tokens'] for s in baseline['blocks']]
        for r,b in zip(runs,baseline['runs']):
            assert r['input_ids']==b['input_ids'] and r['response']==b['response']
        details=dict(prediction_matches=sum(r[1] for a in seats for r in a),
                     longest_decode_s=max(r[2] for a in seats for r in a),
                     all_output_ids_equal=True)
    return dict(**details,model=base['name'],sha256=start['sha'],bytes=base['bytes'],chain=start['chain'],
                parent_root=parent['root'],final_height=h+18,final_root=slots[-1]['root'],
                payments=54,output_ids=360,below_5s=sum(t<5 for t in times),
                mean_s=statistics.mean(times),max_s=max(times),start_intervals_s=gaps,
                restore_s=[rows[n]['seconds'] for n in (1,-3)],audit_s=[rows[n]['seconds'] for n in ((-2,) if ahead else (2,-2))],
                runs=runs,blocks=[{k:r[k] for k in ('height','tx','root','votes','payments','tokens','seconds')} for r in slots])

def read(folder,i,mode='pace'):
    return [json.loads(line) for line in (folder/f'{mode}{i}.jsonl').read_text().splitlines()]

if __name__=='__main__':
    root=Path(sys.argv[1])
    records=[]
    for i in (2,3):
        b=check(read(root,i),i)
        overlap=check(read(root,i,'ahead'),i,b)
        priority=check(read(root,i,'priority'),i,overlap)
        records.append(dict(direct=b,overlap=overlap,priority=priority))
    print(json.dumps(records,indent=2))

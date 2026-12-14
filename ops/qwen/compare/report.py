"""Reduce four isolated run logs. Do not include generated URLs in public results."""
import json,sys,statistics,re
from decimal import Decimal
from pathlib import Path
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'four'))
from score import answers
models=json.loads((here/'models.json').read_text())

def leading(key,text):
    # Also count leading yes/no, old/new and numerically equivalent forms.
    # Exact symbol spelling matters. Never accept a substring of a URL.
    if key in ('authority','logic','quorum','seed'):
        return re.match(r'^(yes|no|old|new)\b',text.lower()) is not None and text.lower().startswith(answers[key])
    if key in ('clock','cash','overlap','fee'):
        m=re.fullmatch(r'[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?',text)
        return bool(m) and Decimal(text.replace(',',''))==Decimal(answers[key])
    return text.rstrip('/')==answers[key] if key=='wallet' else text==answers[key]

def digest(path,idx):
    if not __debug__:raise ValueError('use assertions')
    model=models[idx]
    width=33554432
    n=(model['size']+width-1)//width
    data=[json.loads(l) for l in path.read_text().splitlines()]
    def group(event):return [d for d in data if d['event']==event]
    start,=group('start')
    assert start['model']==model['sha256']
    assert len(bytes.fromhex(start['chain']))==32 and start['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    upload=group('upload')
    assert [d['part'] for d in upload]==list(range(n))
    assert all(d['height']==i+5 and d['size']==min(width,model['size']-width*i) and
               d['payments']==1 and d['votes']==4 for i,d in enumerate(upload))
    assert len(group('audit'))>=1
    def audit(d,b):
        assert d['roots']==[b['root']]*4 and d['height']==b['height']
    audit(group('audit')[0],upload[-1])
    archived,=group('archived')
    assert archived['bytes']==model['size'] and archived['root']==upload[-1]['root']
    events=group('slot')
    assert [s['phase'] for s in events]==['open','payment-only','resume']
    assert [s['cursor'] for s in events]==[0,0,20]
    assert [s['count'] for s in events]==[20,0,20]
    assert [s['height'] for s in events]==[n+5,n+6,n+7]
    assert all(s['votes']==4 and s['payments']==3 and s['count']==len(s['tokens']) for s in events)
    assert [s['model'] for s in group('reconstructed')]==[start['model']]*2
    assert {s['test'] for s in group('rejected')}=={'old height','duplicate open','wrong cursor','wrong request','second archive','bad payment'}
    assert len(group('audit'))==2
    audit(group('audit')[1],events[-1])
    result,=group('result')
    assert result['root']==events[-1]['root'] and result['height']==n+7 and result['tokens']==40
    assert result['model']==start['model'] and result['chain']==start['chain']
    assert data[-1]['event']=='done' and data[-1]['name']==model['name']
    grades,leading_hits={},{}
    for item in group('local'):
        key=item['case']
        assert key in answers and key not in grades
        text=item['answer'].strip().partition('\n')[0].strip().removesuffix('.')
        if key in ('authority','logic','quorum','seed'):text=text.lower()
        grades[key]=text==answers[key]
        leading_hits[key]=leading(key,text)
    assert grades.keys()==answers.keys()
    worst=max(s['seconds'] for s in upload+events)
    first=group('prompt')[0]
    return dict(name=model['name'],chain=start['chain'],roster=start['roster'],sha256=start['model'],
                bytes=model['size'],chunks=n,archive_last_height=n+4,archive_root=archived['root'],
                upload_mean_s=statistics.mean(s['seconds'] for s in upload),
                upload_max_s=max(s['seconds'] for s in upload),payments=n+9,
                input_tokens=len(first['ids']),question=first['question'],tokens=40,request=result['request'],
                final_height=result['height'],final_root=result['root'],answer=result['answer'],
                slot_s={s['phase']:s['seconds'] for s in events},
                restore_s=[s['seconds'] for s in group('reconstructed')],
                audit_s=[s['seconds'] for s in group('audit')],rejections=6,
                all_commit_work_under_5s=worst<5,local_first_lines=grades,local_hits=sum(grades.values()),
                leading_answers=leading_hits,leading_hits=sum(leading_hits.values()),
                slot_ids=[s["tx"] for s in events],prompt_ids=first["ids"],output_ids=events[0]["tokens"]+events[2]["tokens"])
def follow(base,i,r):
    data=[json.loads(l) for l in (base/f'short{i}.jsonl').read_text().splitlines()]
    assert [row['event'] for row in data]==['reconstructed','prompt','slot','slot','audit','short']
    image,question,a,b,audit,last=data
    assert image['model']==last['model']==r['sha256']
    assert last['chain']==r['chain'] and question['parent']==r['final_root']
    assert a['phase']=='open' and b['phase']=='resume' and b['cursor']==4
    assert a['height']==r['final_height']+1 and b['height']==a['height']+1
    assert all(x['payments']==3 and x['votes']==4 and len(x['tokens'])==x['count']==4 for x in [a,b])
    assert audit['roots']==[last['root']]*4 and last['root']==b['root']
    assert last['height']==audit['height']==b['height'] and last['tokens']==8
    peak,=[int(l) for l in (base/f'short{i}.err').read_text().splitlines() if l.isdigit()]
    r.update(first_trial_cgroup_peak_bytes=peak,
             short_trial=dict(slot_s=[a['seconds'],b['seconds']],question=question['question'],
                              request=last['request'],tokens=8,answer=last['answer'],root=b['root'],
                              height=b['height'],payments=6,work_under_5s=max(a['seconds'],b['seconds'])<5))
def continuous(base,i,r):
    data=[json.loads(l) for l in (base/f'series{i}.jsonl').read_text().splitlines()]
    assert [d['event'] for d in data]==['reconstructed','prompt']+['slot']*6+['audit','series']
    prompt=data[1]
    slots=data[2:8]
    audit,last=data[-2:]
    assert prompt['parent']==r['short_trial']['root']
    assert data[0]['model']==last['model']==r['sha256'] and last['chain']==r['chain']
    assert [s['cursor'] for s in slots]==[4*n for n in range(6)]
    assert [s['phase'] for s in slots]==['open']+['resume']*5
    assert all(s['height']==r['short_trial']['height']+j+1 and s['votes']==4 and s['count']==4
               and len(s['tokens'])==4 and s['payments']==3 for j,s in enumerate(slots))
    assert audit['roots']==[last['root']]*4 and last['root']==slots[-1]['root']
    assert last['height']==audit['height']==slots[-1]['height'] and last['tokens']==24
    times=[s['seconds'] for s in slots]
    gaps=[b['started']-a['started'] for a,b in zip(slots,slots[1:])]
    r['series']=dict(question=prompt['question'],prompt_ids=prompt['ids'],answer=last['answer'],
        slot_ids=[s['tx'] for s in slots],output_ids=[t for s in slots for t in s['tokens']],
        payments=18,height=last['height'],request=last['request'],root=last['root'],
        work_s=times,start_gaps_s=gaps,misses=sum(t>=5 for t in times))

if __name__=='__main__':
    records=[digest(Path(sys.argv[1])/f'test{i}.jsonl',i) for i in range(4)]
    assert len({r['chain'] for r in records})==4 and len({r['roster'] for r in records})==4
    for i,r in enumerate(records):follow(Path(sys.argv[1]),i,r)
    for i,r in enumerate(records):continuous(Path(sys.argv[1]),i,r)
    print(json.dumps(records,indent=2))

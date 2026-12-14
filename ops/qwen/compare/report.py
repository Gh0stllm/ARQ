"""Reduce four isolated run logs. Do not include generated URLs in public results."""
import json,sys,statistics
from pathlib import Path
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'four'))
from score import answers
models=json.loads((here/'models.json').read_text())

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
    grades={}
    for item in group('local'):
        key=item['case']
        assert key in answers and key not in grades
        text=item['answer'].strip().partition('\n')[0].strip().removesuffix('.')
        if key in ('authority','logic','quorum','seed'):text=text.lower()
        grades[key]=text==answers[key]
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
                all_commit_work_under_5s=worst<5,local_first_lines=grades,local_hits=sum(grades.values()))
if __name__=='__main__':
    records=[digest(Path(sys.argv[1])/f'test{i}.jsonl',i) for i in range(4)]
    assert len({r['chain'] for r in records})==4 and len({r['roster'] for r in records})==4
    print(json.dumps(records,indent=2))

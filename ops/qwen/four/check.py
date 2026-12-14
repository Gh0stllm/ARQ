"""Check completeness and timing of the private trial log, without trusting it as a public certificate."""
import json, sys
from pathlib import Path
from statistics import mean
from build import digest, size, width, parts

def check(path):
    if not __debug__:raise RuntimeError('assertions required')
    rows=[json.loads(s) for s in path.read_text().splitlines()]
    def group(event):return [r for r in rows if r['event']==event]
    start,=group('start')
    end,=group('result')
    prompt,=group('prompt')
    assert start['chain']==end['chain'] and start['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    assert start['model']==end['model']==digest and 1<=len(prompt['ids'])<=80
    upload=group('upload')
    assert [r['part'] for r in upload]==list(range(parts))
    assert [r['size'] for r in upload]==[min(width,size-i*width) for i in range(parts)]
    assert all(r['payments']==1 for r in upload)
    archived,=group('archived')
    assert archived['bytes']==size and archived['root']==upload[-1]['root']
    assert [r['model'] for r in group('reconstructed')]==[digest]*2
    slots=group('slot')
    assert [r['phase'] for r in slots]==['open','payment-only','resume','resume']
    assert [r['cursor'] for r in slots]==[0,0,20,40]
    assert [r['count'] for r in slots]==[20,0,20,20]
    assert {r['test'] for r in group('rejected')}=={'old height','duplicate open','wrong cursor','wrong request','second archive','bad payment'}
    assert all(r['payments']==3 and len(r['tokens'])==r['count'] for r in slots)
    assert end['tokens']==60 and slots[-1]['root']==end['root'] and end['height']==parts+8
    blocks=upload+slots
    assert [r['height'] for r in blocks]==list(range(5,end['height']+1))
    assert all(r['votes']==4 for r in blocks)
    audits=group('audit')
    assert len(audits)==2
    for audit,r in zip(audits,[upload[-1],slots[-1]]):
        assert audit['height']==r['height'] and audit['roots']==[r['root']]*4
    def gaps(data):return [b['started']-a['started'] for a,b in zip(data,data[1:])]
    return dict(chain=start['chain'],model=digest,bytes=size,parts=parts,upload_start_mean_s=mean(gaps(upload)),
        worst_upload_work_s=max(r['seconds'] for r in upload),largest_start_gap_s=max(gaps(blocks)),
        work_over_5s=[r['height'] for r in blocks if r['seconds']>5],
        slot_work_s=[r['seconds'] for r in slots],payments=sum(r['payments'] for r in blocks),
        prompt=prompt['question'],answer=end['answer'],tokens=end['tokens'],last_height=end['height'],
        root=end['root'],request=end['request'],rejections=len(group('rejected')))
if __name__=='__main__':print(json.dumps(check(Path(sys.argv[1])),indent=2))

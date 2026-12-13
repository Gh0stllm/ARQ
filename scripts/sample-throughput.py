"""Read 1001 consecutive ARQ explorer rows. Count the 1000 completed intervals."""
import collections,datetime,json,math,subprocess,sys
from pathlib import Path
url='https://vmi3773799.contaboserver.net/v1/blocks'
chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
rows=[]
while len(rows)<1001:
    query='?limit='+str(min(100,1001-len(rows)))
    if rows:query+='&before='+str(rows[-1]['height'])
    batch=json.loads(subprocess.check_output(['curl','--max-time','20','--retry','2','-fsS',url+query]))['blocks']
    assert batch
    for b in batch:
        if rows:assert b['height']==rows[-1]['height']-1
        assert b['chain']==chain
        count=b['transaction_count']
        tx=b.get('transactions',[])
        assert count==(len(tx) if b['action']=='transfer-batch' else int(b['action']!='empty'))
        rows.append(dict(height=b['height'],time=b['proposed_at_unix'],count=count,success=b['success'],
            automated=sum(bool(t.get('automated')) for t in tx),seats=b['seats'],profile=b['profile'],
            action=b['action'],txids=[t['tx'] for t in tx] if tx else ([b['tx']] if count else [])))
rows.reverse()
def describe(r):
    blocks=r[1:]
    ds=[b['time']-a['time'] for a,b in zip(r,blocks)]
    span=sum(ds)
    n=sum(b['count'] for b in blocks)
    ids={t for b in blocks for t in b['txids']}
    return dict(first=blocks[0]['height'],last=r[-1]['height'],blocks=len(blocks),seconds=span,
                transactions=n,unique=len(ids),tps=n/span,mean_block_s=span/len(ds),p95_block_s=sorted(ds)[math.ceil(len(ds)*.95)-1],
                max_gap_s=max(ds),after_height=r[ds.index(max(ds))]['height'],over_10s=sum(x>10 for x in ds),nonpositive=sum(x<=0 for x in ds),
                histogram=collections.Counter(b['count'] for b in blocks),actions=collections.Counter(b['action'] for b in blocks),
                failures=sum(not b['success'] for b in blocks),automated=sum(b['automated'] for b in blocks),
                category5=sum(b['profile']=='ARQ_CAT5_BLOCK_V1' and len(set(b['seats']))>=3 for b in blocks),
                signer_counts=collections.Counter(len(set(b['seats'])) for b in blocks))
result=dict(endpoint=url,chain=chain,utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
            last1000=describe(rows),last100=describe(rows[-101:]),last20=describe(rows[-21:]))
print(json.dumps(result,indent=2))
result['samples']=rows
Path(sys.argv[1]).write_text(json.dumps(result,indent=2))

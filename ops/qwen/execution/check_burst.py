"""Check saved arithmetic. Optionally verify against the local signed archive with --archive."""
import json
from pathlib import Path
import statistics
import sys


def check(report,archive=False):
    rows=report['blocks']
    blocks={r['height']:r for r in rows}
    assert list(blocks)==list(range(80106,80140)) and len(rows)==34
    for row in rows:
        seats=row['seats']
        assert sorted(set(seats))==seats and len(seats)>=8 and set(seats)<=set(range(12))
    if archive:
        from restore import verify,CHAIN,TUNED
        from qwen_execution import split
        from sign_service import ADDRESS
        assert report['model']==TUNED
        verified={}
        for height,row in blocks.items():
            block,body=verify(height)
            assert block['profile']=='ARQ_CAT5_BLOCK_V1' and block['quorum']==8 and block['validator_count']==12
            assert block['seats']==row['seats'] and block['archive_sha256']==row['archive_sha256']
            assert block['transaction_count']==row['transactions'] and block['proposed_at_unix']==row['proposed']
            if 'qwen_execution' in block:
                q=block['qwen_execution']
                output=b''.join(t.to_bytes(4,'little') for t in q['tokens'])
                _,info=split(body,CHAIN,height,dict(output=output.hex()))
                assert info==q
                verified[height]=(info,body)
    seen=set()
    fees=0
    batches=report['batches']
    assert len(batches)==2 and batches[1]['start']>=batches[0]['end']
    for b in batches:
        qs=b['questions']
        assert len(qs)==3 and max(q['submitted'] for q in qs)<min(q['accepted'] for q in qs)
        for q in qs:
            assert b['start']<=q['submitted']<=q['accepted']<=q['done']<=b['end']
            assert q['request'] not in seen and len(bytes.fromhex(q['request']))==32
            seen.add(q['request'])
            assert q['limit']==20 and len(q['heights'])==1 and 1<=q['end_marker']<=20
            height=q['heights'][0]
            assert b['parent']<height<=b['head']
            assert q['fee']==100000+80000*q['input_tokens']+110000*q['limit']
            fees+=q['fee']
            if archive:
                info,body=verified[height]
                assert info['kind']=='open' and info['model']==TUNED and info['sponsor']==ADDRESS
                assert info['request']==q['request'] and info['limit']==info['count']==20
                assert len(info['prompt'])==q['input_tokens'] and int.from_bytes(body[182:190],'little')==q['fee']
                assert next(i+1 for i,t in enumerate(info['tokens']) if t in (151643,151644,151645))==q['end_marker']
        print('batch seconds',round(b['end']-b['start'],3))
    assert fees==25560000 and len(seen)==6
    print('answers/minute',round(360/(batches[-1]['end']-batches[0]['start']),3),'fees',fees)
    for lo,hi in [(80106,80118),(80118,80137)]:
        gaps=[blocks[i+1]['proposed']-blocks[i]['proposed'] for i in range(lo,hi)]
        print(lo,hi,'proposal seconds',min(gaps),statistics.mean(gaps),max(gaps))
    print('Archive signatures verified' if archive else 'Saved data checked. Signature verification requires --archive.')


if __name__=='__main__':
    if not __debug__:raise RuntimeError('assertions required')
    check(json.loads(Path(__file__).with_name('public-burst.json').read_text()),'--archive' in sys.argv)

"""Check the internal consistency of a trial transcript, not the signatures themselves."""
import json, sys
from pathlib import Path

def check(file):
    lines=[json.loads(line) for line in Path(file).read_text().splitlines()]
    def one(event):
        item,=[x for x in lines if x['event']==event]
        return item
    start=one('start')
    assert start['chain_id']==0x41525105 and start['chain']!='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
    assert start['token']=='wGH0ST' and start['gas_price']==10**9 and start['native_height']==4
    slots=[x for x in lines if x['event']=='slot']
    assert [s['height'] for s in slots]==list(range(5,18))
    counts=[s['count'] for s in slots]
    peak=max(counts)==10000
    offline=13 if peak else 15
    tail=[5000,10000,10000] if peak else [2000]*3
    assert counts==[0,1,2,1,0,100,500,1000,2000,*tail,1]
    tip=start['root']
    gas=0
    for s in slots:
        h=s['height']
        assert s['parent']==tip and len(bytes.fromhex(s['root']))==32 and s['root']!=tip
        tip=s['root']
        assert s['seats']==([0,1,2] if h==offline else [0,1,2,3])
        assert 0<s['certified_s']<=s['ready_s'] and s['deadline']==(s['certified_s']<=5)
        assert s['gas']>=s['count']*21000
        if h>=9:assert s['gas']==s['count']*21000
        gas+=s['gas']
        assert s['fee_units']==gas
    cadence=one('cadence')
    assert cadence['elapsed']>=65 and cadence['transactions']==sum(counts) and cadence['fee_units']==gas
    assert one('contract')['value']==42 and len(set(one('rejections')['tests']))==10
    assert one('audited')['root']==tip==one('replayed')['root'] and one('audited')['seats']==4
    assert one('replayed')['height']==17
    assert [x['height'] for x in lines if x['event']=='corrupt_rejected']==[7,offline]
    late=[s['height'] for s in slots if not s['deadline']]
    print(json.dumps(dict(transactions=sum(counts),seconds=cadence['elapsed'],max_transfers=max(counts),
        slowest_s=max(s['certified_s'] for s in slots),slowest_including_sync_s=max(s['ready_s'] for s in slots),
        late=late,gas_nano_wgh0st=gas,tip=tip)))
    return not late
if __name__=='__main__':
    if not __debug__ or len(sys.argv)<2:raise SystemExit('Pass one or more JSONL transcripts with assertions enabled')
    raise SystemExit(0 if all([check(file) for file in sys.argv[1:]]) else 1)

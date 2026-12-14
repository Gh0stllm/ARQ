"""Check every host log from a 4+4+4 staging rehearsal. No keys or network."""
import json
import math
import re
import statistics
import sys
from pathlib import Path

def quorum(seats):
    return 2*seats//3+1

def check(paths, threshold=9, joint=False, selection=False):
    if threshold not in (8,9):
        raise ValueError('unknown trial threshold')
    if not __debug__ or len(paths)!=3:
        raise ValueError('supply three worker logs in placement order with assertions enabled')
    rows={}
    histories=set()
    roots=set()
    outages={}
    minority=[]
    inspections=[]
    sizes=[]
    epochs=set()
    anchors=set()
    payments={}
    selected={}
    joint_roots=set()
    for k,path in enumerate(paths):
        lines=Path(path).read_text().splitlines()
        assert [s for s in lines if s.startswith('PASS ')]==[f'PASS {k}']
        for prefix,count in [('seat=',4),('compression ',1),('host gap ',1),
                             ('minority gap ',int(threshold==8)),('events ',4)]:
            assert sum(s.startswith(prefix) for s in lines)==count
        announced=[line for line in lines if line.startswith('ready ')]
        assert len(announced)==1
        ready=announced[0].split()
        assert int(ready[1])==k and float(ready[2])<int(ready[3])
        epochs.add(int(ready[3]))
        assert (int(announced[0].split()[-1]) if 'quorum' in announced[0] else 9)==threshold
        metadata=[s.split() for s in lines if s.startswith('checkpoint ')]
        assert len(metadata)<=1
        if metadata:
            _,base,total,expected=metadata[0]
            offset=int(base)-3
            assert threshold==8 and offset>0 and 21<=int(total)<=63
            anchors.add((offset,int(total),expected))
        else:
            offset=0
            anchors.add((0,41,None))
        if joint:
            assert threshold==8 and (metadata or selection)
            reports=[s for s in lines if s.startswith('joint replay ')]
            assert len(reports)==4
            for line in reports:
                joint_roots.add(line.split()[-1])
            assert len(joint_roots)==1
            assert set(reports)=={f'joint replay {seat} {24+offset} {next(iter(joint_roots))}'
                                  for seat in range(4*k,4*k+4)}
        if selection:
            assert threshold==8
            reports=[s for s in lines if s.startswith('selection ')]
            assert len(reports)==4
            for line in reports:
                _,seat,num=line.split()
                i=int(seat)
                assert i//4==k and i not in selected
                selected[i]=int(num)
        audited=set()
        for line in lines:
            if line.startswith('payments '):
                assert threshold==8 and not offset
                for seat,h,view,sender,amount,tx in json.loads(line[9:]):
                    assert seat//4==k and (seat,h) not in payments and 4<=h<=24
                    assert -1<=view and 0<=sender<3 and 1<=amount<=1000000
                    assert re.fullmatch('[0-9a-f]{64}',tx)
                    payments[seat,h]=(view,sender,amount,tx)
            if line.startswith('seat='):
                fields=dict(item.split('=',1) for item in line.split())
                assert int(fields['certified_height'])==24+offset
                assert re.fullmatch('[0-9a-f]{64}',fields['root'])
                roots.add(fields['root'])
                audited.add(int(fields['seat']))
            if line.startswith('history '):
                assert re.fullmatch('[0-9a-f]{128}',line.split()[1])
                histories.add(line.split()[1])
            if line.startswith('host gap '):
                h,t,u=line.split()[2:]
                assert int(h)==6+4*k and float(u)-float(t)>=9.99
                outages[int(h)+1]=(float(t),float(u))
            if line.startswith('minority gap '):
                minority.append(tuple(map(float,line.split()[2:])))
            if line.startswith('minority checked '):
                inspections.append(tuple(map(float,line.split()[2:])))
            if line.startswith('compression '):
                assert line.endswith('six pairs ok')
                sizes.append(tuple(map(int,line.split()[1:3])))
                assert 0<sizes[-1][1]<sizes[-1][0]
            if line.startswith('events '):
                for i,h,wall,mode,pre,cat,work in json.loads(line[7:]):
                    h-=offset
                    assert i//4==k and (i,h) not in rows and 4<=h<=24
                    assert mode in ('vote','replay')
                    assert math.isfinite(wall) and wall>=int(ready[3])
                    assert math.isfinite(work) and work>=0
                    assert threshold<=pre<=12 and threshold<=cat<=12
                    rows[i,h]=(wall,mode,work,pre,cat)
        assert audited==set(range(k*4,k*4+4))
        assert sum(s.startswith('history ') for s in lines)==1
    assert len(anchors)==1
    offset,total,expected=anchors.pop()
    if joint:
        assert joint_roots==roots
    if expected is not None:
        assert roots=={expected}
    assert len(epochs)==len(roots)==len(histories)==1 and len(rows)==12*21
    assert len(outages)==len(sizes)==3
    times={}
    for h in range(4,25):
        times[h]=sorted(rows[i,h][0] for i in range(12))[threshold-1]
    if threshold==9:
        for h,(t,u) in outages.items():
            assert times[h-1]<=t+.3 and min(rows[i,h][0] for i in range(12))>=u-.3
        for h in (19,20):
            assert all(rows[i,h][1]=='replay' for i in (0,4,8))
            assert all(rows[i,h][1]=='vote' for i in range(12) if i%4)
        blocked=set(outages)
    else:
        for h,(t,u) in outages.items():
            host=(h-7)//4
            assert times[h-1]<=t+.3
            for slot in (h,h+1):
                assert t<times[slot]<u
                assert any(rows[i,slot][1]=='vote' for i in range(12) if i//4!=host)
                for i in range(12):
                    wall,mode,_,pre,cat=rows[i,slot]
                    assert pre==cat==8
                    if i//4==host:
                        assert mode=='replay' and wall>=u-.3
                    else:
                        # A signer can finish by replaying a peer's final archive.
                        # All eight live seats must finish before the host returns.
                        assert t<wall<u
        assert len(minority)==3
        cut=max(t for t,_ in minority)
        restore=min(u for _,u in minority)
        assert restore-cut>=8 and times[18]<cut+.3
        if payments or inspections:
            assert len(inspections)==3
            assert sorted(t for t,_ in inspections)==sorted(t for t,_ in minority)
            assert all(cut<checked<restore-.3 for _,checked in inspections)
        assert min(rows[i,19][0] for i in range(12))>=restore-.3
        blocked={19}
    for i in range(12):
        assert all(rows[i,h][0]<rows[i,h+1][0] for h in range(4,24))
    intervals={h:round(times[h]-times[h-1],4) for h in range(5,25)}
    stable=[t for h,t in intervals.items() if h not in blocked and h-1 not in blocked]
    result=dict(root=roots.pop(),history=histories.pop(),intervals={h+offset:t for h,t in intervals.items()},
                ordinary_mean_s=round(statistics.mean(stable),4),ordinary_max_s=max(stable),
                ordinary_min_s=min(stable),normal_count=len(stable),archives=sizes,
                replays=sum(mode=='replay' for _,mode,*_ in rows.values()),
                quorum=threshold,blocks=len(times),signed_transfers=total)
    if selection:
        assert set(selected)==set(range(12)) and payments
        for i,count in selected.items():
            assert count>0 and count==sum(rows[i,h][1]=='vote' for h in range(4,25))
        result.update(locked_votes=sum(selected.values()),selection_seats=len(selected))
    if joint:
        result.update(joint_replay_seats=12)
    if offset:
        result.update(checkpoint=offset+3,final_height=offset+24)
    if payments:
        from proposals import leader
        assert set(payments)==set(rows)
        ids=set()
        replacements={}
        issuers=set()
        for h in range(4,25):
            entries=[payments[i,h] for i in range(12)]
            assert len({r[1:] for r in entries})==1
            views={r[0] for r in entries if r[0]>=0}
            assert views
            for i,r in enumerate(entries):
                assert r[0]>=0 or rows[i,h][1]=='replay'
            if min(views)>0:
                replacements[h]=sorted(views)
            if h in (5,7,9,11,13,15,17):
                assert min(views)>0
            if h in (7,11,15):
                assert leader(h,0)//4==(h-7)//4
                assert entries[0][1]!=leader(h,0)//4
            ids.add(entries[0][3])
            issuers.add(entries[0][1])
        assert len(ids)==21 and len(issuers)==3
        result.update(signed_transfers=len(ids),fresh_clients=len(issuers),
                      replacement_views=replacements)
    print(json.dumps(result,sort_keys=True))
    assert min(stable)>4 and max(stable)<6, 'ordinary completion interval outside staging gate'
    return result

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--threshold',type=int,choices=(8,9),default=9)
    parser.add_argument('--joint',action='store_true',help='require successor audit for every seat')
    parser.add_argument('--selection',action='store_true')
    parser.add_argument('logs',nargs=3)
    args=parser.parse_args()
    check(args.logs,args.threshold,args.joint,args.selection)

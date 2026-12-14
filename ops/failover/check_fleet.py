"""Check every host log from a 4+4+4 staging rehearsal. No keys or network."""
import json
import statistics
import sys
from pathlib import Path

def quorum(seats):
    return 2*seats//3+1

def check(paths):
    if not __debug__ or len(paths)!=3:
        raise ValueError('supply three worker logs in placement order with assertions enabled')
    rows={}
    histories=set()
    roots=set()
    outages={}
    sizes=[]
    for k,path in enumerate(paths):
        lines=Path(path).read_text().splitlines()
        assert f'PASS {k}' in lines
        audited=set()
        for line in lines:
            if line.startswith('seat='):
                fields=dict(item.split('=',1) for item in line.split())
                assert fields['certified_height']=='24'
                roots.add(fields['root'])
                audited.add(int(fields['seat']))
            if line.startswith('history '):
                histories.add(line.split()[1])
            if line.startswith('host gap '):
                h,t,u=line.split()[2:]
                assert int(h)==6+4*k and float(u)-float(t)>=9.99
                outages[int(h)+1]=(float(t),float(u))
            if line.startswith('compression '):
                assert line.endswith('six pairs ok')
                sizes.append(tuple(map(int,line.split()[1:3])))
            if line.startswith('events '):
                for i,h,wall,mode,pre,cat,work in json.loads(line[7:]):
                    assert i//4==k and (i,h) not in rows
                    assert 9<=pre<=12 and 9<=cat<=12
                    rows[i,h]=(wall,mode,work)
        assert audited==set(range(k*4,k*4+4))
        assert sum(s.startswith('history ') for s in lines)==1
    assert len(roots)==len(histories)==1 and len(rows)==12*21
    assert len(outages)==len(sizes)==3
    times={}
    for h in range(4,25):
        times[h]=sorted(rows[i,h][0] for i in range(12))[quorum(12)-1]
    for h,(t,u) in outages.items():
        assert times[h-1]<=t+.3 and min(rows[i,h][0] for i in range(12))>=u-.3
    for h in (19,20):
        assert all(rows[i,h][1]=='replay' for i in (0,4,8))
        assert all(rows[i,h][1]=='vote' for i in range(12) if i%4)
        assert all(rows[i,h][0] < rows[i,h+1][0] for i in range(12))
    intervals={h:round(times[h]-times[h-1],4) for h in range(5,25)}
    stable=[t for h,t in intervals.items() if h not in outages and h-1 not in outages]
    result=dict(root=roots.pop(),history=histories.pop(),intervals=intervals,
                ordinary_mean_s=round(statistics.mean(stable),4),ordinary_max_s=max(stable),
                ordinary_min_s=min(stable),normal_count=len(stable),archives=sizes,
                replays=sum(mode=='replay' for _,mode,_ in rows.values()),
                quorum=quorum(12),blocks=len(times),signed_transfers=1+sum(h%3+1 for h in range(5,25)))
    print(json.dumps(result,sort_keys=True))
    assert min(stable)>4 and max(stable)<6, 'ordinary completion interval outside staging gate'
    return result

if __name__=='__main__':
    check(sys.argv[1:])

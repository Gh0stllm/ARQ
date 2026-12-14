"""Compare every isolated proposal decision with independently checked mainnet roots."""
from pathlib import Path
import json
import sys
from statistics import mean


def require(ok):
    if not ok:
        raise ValueError('inconsistent replay evidence')


def check(reference, logs):
    require(len(reference)==18 and len(logs)==3)
    rows={}
    for group,log in enumerate(logs):
        for line in log:
            x=json.loads(line)
            h,i=x['h'],x['seat']
            require(type(i) is int and i//4==group and h in reference and
                    (h,i) not in rows and x['voting'] is False and
                    x['root']==reference[h] and 0<=x['select_ms']<=x['total_ms']<5000 and
                    0<x['compressed'] and 0<x['bytes'] and x['view']>=0)
            rows[h,i]=x
    require(len(rows)==216)
    for h in reference:
        require(len({rows[h,i]['bytes'] for i in range(12)})==1)
    return dict(kind='archived-mainnet-batches',first=min(reference),last=max(reference),
                heights=len(reference),seats=12,hosts=3,comparisons=len(rows),voting=False,
                matched=True,compressionRoundTrips=len(rows),
                maxSelectionMs=max(x['select_ms'] for x in rows.values()),
                maxTotalMs=max(x['total_ms'] for x in rows.values()),
                meanTotalMs=round(mean(x['total_ms'] for x in rows.values()),2),
                maxView=max(x['view'] for x in rows.values()),
                bodySizes=sorted(set(x['bytes'] for x in rows.values())),
                finalRoot=reference[max(reference)])


if __name__=='__main__':
    reference={int(h):r for h,r in json.loads(Path(sys.argv[1]).read_text()).items()}
    print(json.dumps(check(reference,[Path(f).read_text().splitlines() for f in sys.argv[2:]]),indent=2))

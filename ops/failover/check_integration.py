"""Cross-check independent hosts and local client / publication logs."""
import json,statistics,sys
from pathlib import Path
from coordination import require

def check(paths):
    require(len(paths)==3)
    rows,down,up,wallet,published={},{},{},{},{}
    for host,path in enumerate(paths):
        log=Path(path).read_text().splitlines()
        require(log.count(f'PASS {host}')==1 and log.count(f'halted {host}')==1)
        for line in log:
            if line.startswith('row '):
                _,i,h,root,tx,receipt,mode,strong,legacy,wall=line.split()
                i,h=int(i),int(h)
                require(i//4==host and 4<=h<=24 and (i,h) not in rows and
                        8<=int(strong)<=12 and 8<=int(legacy)<=12 and mode in ('vote','replay')
                        and all(len(bytes.fromhex(v))==32 for v in (root,tx,receipt)))
                rows[i,h]=(root,tx,receipt,mode,int(strong),int(legacy),float(wall))
            if line.startswith(('down ','up ')):
                kind,k,stamp=line.split()
                require(int(k)==host)
                (down if kind=='down' else up)[host]=float(stamp)
            if line.startswith('wallet '):
                _,h,tx=line.split()
                require(host==0 and int(h) not in wallet)
                wallet[int(h)]=tx
            if line.startswith('published '):
                _,h,root,action=line.split()
                require(host==0 and int(h) not in published)
                published[int(h)]=(root,action)
    require(len(rows)==252 and len(published)==21 and set(wallet)=={5,6,21,23})
    times={}
    for h in range(4,25):
        col=[rows[i,h] for i in range(12)]
        require(len(set(r[:3] for r in col))==1 and published[h][0]==col[0][0])
        if h in wallet:
            require(wallet[h]==col[0][1])
        require(published[h][1]==('transfer' if h in wallet or h==4 else 'empty'))
        times[h]=sorted(r[-1] for r in col)[7]
    for host in range(3):
        require(up[host]-down[host]>=11.49)
        for h in [7+4*host,8+4*host]:
            for i in range(12):
                r=rows[i,h]
                require(r[4:6]==(8,8))
                if i//4==host:
                    require(r[3]=='replay' and r[-1]>=up[host]-.25)
                else:
                    require(down[host]<r[-1]<up[host])
    intervals=[times[h]-times[h-1] for h in range(5,25) if h!=19]
    require(14<=times[19]-times[18]<=16)
    return dict(blocks=21,workers=12,quorum=8,hosts=3,certifiedReceipts=len(rows),
                compressedRoundTrips=len(rows),published=len(published),walletHeights=sorted(wallet),
                outages=3,minorityGapSeconds=round(times[19]-times[18],4),
                intervalMean=round(statistics.mean(intervals),4),intervalMin=round(min(intervals),4),
                intervalMax=round(max(intervals),4),lastRoot=rows[0,24][0],mainnet=False)

if __name__=='__main__':
    print(json.dumps(check(sys.argv[1:]),indent=2))

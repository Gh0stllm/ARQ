"""Virtual clock, fixed 600s Bitcoin blocks. No live timing or RPC."""
from helix import *
o=Path(os.environ['O'])
a=json.loads((o/'results.json').read_text())
records=a['records']
ready=[];pending=[];floor=FIRST-1;worst=0;published=0;windows=[];complete=[]
def tick(now):
 global floor,published
 if now%600 or 3600<now<=10800:return
 for row in pending:row[1]+=1
 while pending and pending[0][1]>=6:
    header,_,sent=pending.pop(0)
    check(header['first']==floor+1)
    floor=header['last'];complete.append((floor,sent,now))
 while ready:
    pending.append([ready.pop(0),1,now]);published+=1
for n in range(FIRST,LAST+1):
 now=5*(n-FIRST+1)
 raw=(o/'archives'/f'{n}.commit').read_bytes()
 windows.append(H(b'\0'+U(n)+U(len(raw))+raw))
 if len(windows)==720 or n==LAST:
    hdr=records[(n-FIRST)//720]['header']
    check(tree(windows).hex()==hdr['merkle'])
    ready.append(hdr);windows=[]
 tick(now)
 worst=max(worst,n-floor)
 if now==10800:check(len(ready)==2 and len(pending)==1 and n==FIRST+2159)
for t in range(now+600,now+6001,600):tick(t)
check(floor==LAST and published==14)
print(json.dumps(dict(virtual_seconds=now,slot_seconds=5,modeled_BTC_interval=600,outage_seconds=7200,slots_during_outage=1440,max_unsealed_blocks=worst,seal_height_sent_confirmed_seconds=complete)))

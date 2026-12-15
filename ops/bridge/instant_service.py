"""Sign only committed local burns. Payer holds the operator's exclusive nonce lock."""
import fcntl,json,os,subprocess,sys,time
from pathlib import Path
from instant_link import enabled,require,ROOT
from instant_observer import save,load,BASE

PAYOUTS=Path('/var/lib/arq-instant-payouts')
OPERATOR='0xe1a3547af30e35444cab740d54eb289de24c2f39'
ESCROW='0x06749a7162b0de81ff6d28466b6f58428778a01a'
def call(action,host,h=None,packets=None):
    args=[BASE/'node',BASE/'host.mjs',action,str(host)]
    if h is not None:args.append(str(h))
    out=subprocess.run(args,input=json.dumps(packets).encode(),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=120,check=True)
    if out.stdout:return json.loads(out.stdout)

def jobs():
    for p in sorted((ROOT/'burns').glob('*.json'),key=lambda x:int(x.stem)):
        item=load(p)
        require(int(p.stem)==item['height'])
        yield item

def signer(host):
    previous=0
    done=set()
    packets={}
    while True:
        try:
            if time.monotonic()-previous>10 or not previous:
                state=call('keys',host)
                previous=time.monotonic()
            live=enabled() and not state['paused']
            if live:
                for item in jobs():
                    h=item['height']
                    if h in done:continue
                    if h in packets and packets[h]['expiry']>time.time()+120:continue
                    try:
                        pkt=call('sign',host,h)
                        require(pkt['id']=='0x'+item['tx'])
                        if pkt.get('consumed'):
                            done.add(h)
                            packets.pop(h,None)
                        else:packets[h]=pkt
                    except Exception as ex:print('Seat checks pending',h,type(ex).__name__,flush=True)
            save(ROOT/'approved.json',dict(live=live,at=time.time(),generation=state['generation'],
                packets=list(packets.values()) if live else []),True)
        except Exception as ex:print('Signer waiting',type(ex).__name__,flush=True)
        time.sleep(.7)

def groups(item,peers,now):
    buckets={}
    for msg in peers:
        for row in msg['approvals']:
            if (row['host']!=msg['host'] or row['id']!='0x'+item['tx'] or row['height']!=item['height']
                or not now+30<row['expiry']<=now+300):continue
            buckets.setdefault(row['expiry'],{})[row['host']]=row
    return [list(group.values()) for _,group in sorted(buckets.items(),reverse=True) if len(group)>=2]

def sender():
    lock=Path('/var/lib/gh0st-relayer/advance.lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    previous=0
    while True:
        try:
            if not previous or time.monotonic()-previous>12:
                state=call('checkpayer',0)
                previous=time.monotonic()
            data=load(ROOT/'collection.json')
            require(abs(time.time()-data['at'])<15)
            peers=[x for x in data['hosts'] if x.get('live') and x['generation']==state['generation']
                and abs(time.time()-x['at'])<18]
            n=len({x['host'] for x in peers})*4
            live=enabled() and n>=8 and not state['paused']
            save(PAYOUTS/'status.json',dict(active=live,escrow=ESCROW,operator=OPERATOR,signers=n,
               at=int(time.time()*1000),generation=state['generation'],height=data['height']),True)
            if live:
                for item in jobs():
                    if (PAYOUTS/(item['tx']+'.json')).exists():continue
                    options=groups(item,peers,time.time())
                    if options or (Path('/var/lib/arq-instant-journal')/('0x'+item['tx']+'.signed')).exists():
                        call('pay',0,item['height'],options[0] if options else [])
        except Exception as ex:print('Sender waiting',type(ex).__name__,flush=True)
        time.sleep(.8)
if __name__=='__main__':
    if sys.argv[1:]==['pay']:sender()
    elif len(sys.argv)==3 and sys.argv[1]=='sign' and sys.argv[2] in ('0','1','2'):signer(int(sys.argv[2]))
    else:raise ValueError('unknown service')

"""Read-only observation of independently checked deposits and local burns.
No wallet keys, outbound network or transaction submission in this process.
"""
import hashlib,json,os,re,subprocess,sys,tempfile,time
from pathlib import Path
from import_deposits import reference,instant_box
from retention import read
from instant_link import PREFIX,BOX

BASE=Path('/opt/arq-instant-79125')
SCAN=Path('/var/lib/arq-instant-scan')
OUT=Path('/var/lib/arq-instant-verified')
SEATS=Path('/var/lib/arq-epoch12')
FIRST=90412

def check(x):
    if not x:raise ValueError('observer consistency')

def put(path,raw,replace=False):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
        tmp=Path(f.name)
        f.write(raw)
        f.flush()
        os.fchmod(f.fileno(),0o644)
        os.fsync(f.fileno())
    try:
        if replace:os.replace(tmp,path)
        else:
            try:os.link(tmp,path)
            except FileExistsError:check(path.read_bytes()==raw)
    finally:tmp.unlink(missing_ok=True)
    fd=os.open(path.parent,os.O_DIRECTORY|os.O_RDONLY)
    try:os.fsync(fd)
    finally:os.close(fd)

def save(path,obj,replace=False):
    put(path,json.dumps(obj,separators=(',',':')).encode(),replace)

def load(path):
    check(not path.is_symlink() and path.is_file() and path.stat().st_size<=34000000)
    return json.loads(path.read_bytes())

def witness(path):
    check(re.fullmatch('[0-9a-f]{64}',path.stem))
    job=load(path)
    height=job['bundle']['anchorHeight']
    check(type(height)==int and 138502770<height<2**53)
    anchor=SCAN/'anchors'/str(height)
    check(not anchor.is_symlink())
    data=anchor.read_bytes()
    check(re.fullmatch(b'0x[0-9a-f]{64}\n',data))
    check(re.fullmatch('0x[0-9a-f]{64}',job['hash']))
    put(OUT/'anchors'/str(height),data)
    proof=json.dumps(job['bundle'],separators=(',',':')).encode()
    digest=hashlib.sha3_256(proof).digest()
    target=OUT/'proofs'/(digest.hex()+'.json')
    put(target,proof)
    deposit,recipient,units=subprocess.check_output([BASE/'node',BASE/'admit.mjs',target,digest.hex(),instant_box,'--instant'],
        env={'ARQ_PROOF_BIN':str(BASE)},text=True,timeout=8,stderr=subprocess.DEVNULL).split()
    check(deposit==path.stem)
    body=reference(instant_box,recipient,units,digest)
    check(body.startswith(PREFIX))
    save(OUT/'jobs'/path.name,dict(deposit_id=deposit,recipient=recipient,units=units,escrow=instant_box,
         tx=hashlib.sha3_256(body).hexdigest(),source=job['hash'],proof=digest.hex(),body=body.hex()))

def tip(path):
    with (path/'db/snapshot').open('rb') as f:
        head=f.read(55)
    check(head[:15]==b'ARQ_LOCAL_DB_V1')
    return int.from_bytes(head[47:55],'little')

def observe(local,h,rh):
    receipt=(local/'receipts'/str(h)).read_text()
    rec=dict(f.split('=',1) for f in receipt.split())
    check(rec['success']=='true' and int(rec['height'])==h)
    # Read the archive even where the receipt gas happens to match another operation.
    if int(rec['gas'])!=5981:return
    raw=read(local/'blocks'/str(h))
    if int.from_bytes(raw[35:39],'little')!=3481:return
    body=raw[39:3520]
    if body[114]!=10 or body[115:135]!=BOX:return
    check(hashlib.sha3_256(body).hexdigest()==rec['tx'])
    target=OUT/'burns'/f'{h}.json'
    previous=dict(f.split('=',1) for f in (local/'receipts'/str(h-1)).read_text().split())
    put(target.with_suffix('.bin'),raw)
    if target.exists():check(load(target)['tx']==rec['tx'])
    else:save(target,dict(commit=dict(rec,height=h,parent=previous['root']),height=h,tx=rec['tx'],fromBlock=max(138502760,rh-150)))

def run(host):
    check(host in (0,1,2))
    locals=[SEATS/f'seat-{i}'/f'val-{i}' for i in range(4*host,4*host+4)]
    cursor=OUT/'cursor'
    h=load(cursor) if cursor.exists() else FIRST
    while True:
        try:
            scan=load(SCAN/'status.json')
            check(scan['escrow']==instant_box and scan['active'] and 0<=time.time()-scan['at']/1000<18)
            for path in (SCAN/'jobs').glob('*.json'):
                if not (OUT/'jobs'/path.name).exists():
                    try:witness(path)
                    except Exception:print('Deposit verification pending',flush=True)
            height=min(map(tip,locals))
            if h<=height:
                for n in range(h,height+1):
                    observe(locals[0],n,scan['height'])
                save(cursor,height+1,True)
                h=height+1
            recent=sorted((OUT/'jobs').glob('*.json'),key=lambda p:p.stat().st_mtime_ns)[-64:]
            ready=[load(p)['tx'] for p in recent]
            packet={'host':host,'at':time.time(),'height':height,'scan':scan,'ready':ready,'approvals':[]}
            approvals=OUT/'approved.json'
            if approvals.exists():
                items=load(approvals)
                if abs(time.time()-items['at'])<25:
                    packet['approvals']=items['packets'][:8]
                    packet['live']=items.get('live',False)
                    packet['generation']=items.get('generation')
            save(OUT/'public.json',packet,True)
            if host==0:
                peers=[packet]
                for i in (1,2):
                    try:
                        peer=load(SEATS/'seat-0'/'instant-inbox'/str(i))
                        check(peer['host']==i and abs(time.time()-peer['at'])<15 and abs(height-peer['height'])<=3)
                        peers.append(peer)
                    except (ValueError,TypeError,KeyError,OSError):pass
                save(OUT/'collection.json',dict(at=time.time(),height=height,hosts=peers),True)
        except Exception as exc:print('Observation pending',type(exc).__name__,flush=True)
        time.sleep(.7)

if __name__=='__main__':run(int(sys.argv[1]))

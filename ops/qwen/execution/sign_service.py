"""One prepaid public job at a time. The HTTP service can only request a fixed-format call over a local socket."""
from pathlib import Path
from guard_health import healthy
import json,os,hashlib,subprocess,socketserver,re,time,tempfile,shutil,sqlite3
from sponsor import Budget,public_call
from restore import CHAIN,VIEW,TUNED as MODEL,verify
from qwen_execution import split

HOME=Path('/var/lib/arq-qwen-sponsor')
SOCK=Path('/run/arq-q20-sign/public.sock')
KEY=HOME/'sponsor.arqkey'
BIN=Path('/opt/arq-chain/bin')
ADDRESS='4c00029774a2205b4a37dabcd6ab9c54f4542a1692df284e3f63214b479dbcef'
ACTIVE=HOME/'active.json'
PENDING=HOME/'pending'
GUARD=Path('/run/arq-qwen-guard/health.json')
def cmd(tool,*args):
    return subprocess.check_output([BIN/tool,*map(str,args)],text=True,timeout=4,stderr=subprocess.DEVNULL).strip()
def atomic(p,data):
    tmp=p.with_name(p.name+'.next')
    with tmp.open('wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(p)
def save(p,obj):
    atomic(p,json.dumps(obj,separators=(',',':')).encode())
def result(key):return HOME/(key+'.result')

def update():
    if not ACTIVE.is_file():
        if PENDING.exists():raise RuntimeError('unreconciled call')
        return
    job=json.loads(ACTIVE.read_bytes())
    target=result(job['id'])
    if target.exists():
        PENDING.unlink(missing_ok=True)
        ACTIVE.unlink()
        return
    request=job['request']
    cursor=len(job['tokens'])
    step=VIEW/'inference'/f'{request}-{cursor}.json'
    if not step.exists():return
    index=json.loads(step.read_bytes())
    h=index['height']
    if json.loads((VIEW/'head.json').read_bytes())['height']<h:return
    row,body=verify(h)
    info=row['qwen_execution']
    # Check body identity, seat signatures, output lengths, call digest and cursor.
    output=b''.join(t.to_bytes(4,'little') for t in info['tokens'])
    _,decoded=split(body,CHAIN,h,dict(output=output.hex()))
    if (info['model']!=MODEL or decoded!=info or info['request']!=request or info['cursor']!=cursor or info['count']!=20
        or hashlib.sha3_256(body).hexdigest()!=index['body_id'] or (cursor==0)!=(info['kind']=='open')):
        raise ValueError('unexpected execution step')
    if not cursor:
        raw=PENDING.read_bytes()
        if (hashlib.sha3_256(raw).hexdigest()!=request or body[92:92+len(raw)]!=raw
            or int.from_bytes(raw[90:98],'little')!=job['fee']):
            raise ValueError('unexpected sponsor call')
        if info['sponsor']!=ADDRESS or info['limit']!=120:raise ValueError('unexpected opening')
        args,fee=public_call(info['prompt'],job['consent'])
        if fee!=job['fee'] or int(row['fee'])<fee:raise ValueError('wrong fee')
        budget.confirm(bytes.fromhex(job['id']),args,fee)
    job['heights'].append(h)
    job['tokens'].extend(info['tokens'])
    if len(job['tokens'])==120:
        job['state']='complete'
        save(target,job)
        PENDING.unlink(missing_ok=True)
        ACTIVE.unlink()
    else:save(ACTIVE,job)

def answer(req):
    key=req['id']
    if not isinstance(key,str) or not re.fullmatch('[0-9a-f]{64}',key):raise ValueError()
    update()
    if result(key).is_file():return 200,json.loads(result(key).read_bytes())
    if ACTIVE.exists():
        job=json.loads(ACTIVE.read_bytes())
        if job['id']==key:return 202,job
        return 429,dict(state='busy')
    if set(req)=={'id'}:return 404,dict(state='unknown')
    if set(req)!={'id','tokens','consent'}:raise ValueError()
    test=Path('/opt/arq-q20/testing')
    if test.exists() and test.read_text().strip()!=key:
        return 503,dict(state='paused')
    guard=json.loads(GUARD.read_bytes())
    if not (0<=time.time()-guard['published']<7 and healthy(guard)):
        raise RuntimeError('not fresh')
    tokens=req['tokens']
    args,fee=public_call(tokens,req['consent'])
    if (not (Path('/opt/arq-q20/execute')).is_file()
        or not all(Path(f'/run/arq-q20/tuned-{i}').is_socket() for i in range(4))):
        return 503,dict(state='paused')
    with tempfile.TemporaryDirectory(dir=HOME) as d:
        shutil.copyfile(VIEW/'snapshot',Path(d)/'snapshot')
        fields=lambda text:dict(t.split('=',1) for t in text.split() if '=' in t)
        acct=fields(cmd('arq-node','account',d,ADDRESS))
        tip=fields(cmd('arq-local-validator','ai-view',d))
        if (tip.get('updated')!='11' or tip.get('active')=='true' or tip['parts']!='34' or int(acct['balance'])<fee
            or acct['policy']!='Some(Ml)' or cmd('arq-wallet','address',KEY)!=ADDRESS):
            return 503,dict(state='paused')
        budget.reserve(bytes.fromhex(key),tokens,req['consent'])
        dest=Path(d)/'call'
        cmd('arq-wallet','sign',KEY,CHAIN,ADDRESS,acct['nonce'],acct['version'],int(tip['height'])+120,
            fee,1,dest,'call',MODEL,0,args.hex())
        raw=dest.read_bytes()
        if (raw[2:34].hex()!=CHAIN or raw[34:66].hex()!=ADDRESS or raw[114]!=3 or raw[115:147].hex()!=MODEL
            or any(raw[147:163]) or raw[167:-3310]!=args or int.from_bytes(raw[90:98],'little')!=fee
            or int.from_bytes(raw[98:114],'little')!=1):
            raise ValueError('wrong transaction')
        job=dict(id=key,state='running',consent=req['consent'],request=hashlib.sha3_256(raw).hexdigest(),
                 tokens=[],heights=[],fee=fee)
        save(ACTIVE,job)
        atomic(PENDING,raw)
        return 202,job

class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(3)
        try:
            r=answer(json.loads(self.rfile.read(8192)))
        except (KeyError,ValueError,TypeError,sqlite3.IntegrityError):r=400,dict(state='rejected')
        except Exception as e:
            print('Request paused',type(e).__name__,flush=True)
            r=503,dict(state='paused')
        self.wfile.write(json.dumps(r).encode())
class Service(socketserver.UnixStreamServer):
    def service_actions(self):
        try:update()
        except Exception as e:print('Public Qwen confirmation paused',type(e).__name__,flush=True)
    def handle_error(self,*args):pass
if __name__=='__main__':
    if not __debug__:raise RuntimeError('checks required')
    budget=Budget(HOME/'sponsor.sqlite')
    SOCK.unlink(missing_ok=True)
    with Service(str(SOCK),Handler) as s:
        SOCK.chmod(0o660)
        s.serve_forever(poll_interval=1)

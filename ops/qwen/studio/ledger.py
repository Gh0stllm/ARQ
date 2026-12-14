"""On-demand, public staging prompts. No connection or keys for mainnet."""
import fcntl,grp,hashlib,json,os,re,shutil,socketserver,threading,time
from pathlib import Path
from trial import MODEL,net,chain,parallel,check_tip,archive
from exercise import Trial,post,tokens,spec
from look_workers import workers
from ahead import windows

PINS={
 'gemma':(2,'58c388804c10630e04e395fe702d804ae97e7b2f7c23a217b7794b1e0f1108bc',
          '04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19',
          '4d1b7222cb7a5be101112cc69cdaeaafc64c1041996768c28370b1f7b6e0f74b'),
 'phi':(3,'04ba7ecb38e73eae30c56dc29d5cba1656c291616580a2305968931956143b3e',
        '88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a',
        'aa3b01b36f8fb062402cd620354a96e753ef6bc2b2581137b1e6c5a7c9e72477')}
SOCK=Path('/run/arq-staging/ledger.sock')
RUNS=Path('public-runs')
LOCK=threading.Lock()
HALT=threading.Event()
MODEL_NAME=os.environ['STUDIO_MODEL']

def atomic(path,obj):
    tmp=path.with_suffix('.tmp')
    with tmp.open('w') as f:
        json.dump(obj,f,allow_nan=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp,path)
    fd=os.open(path.parent,os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)

def agree(fn):
    values=parallel(fn)
    if any(x!=values[0] for x in values):raise RuntimeError('worker mismatch')
    return values[0]

def write_answer(file,record,question):
    committing=False
    try:
        try:
            prompt=agree(lambda i:tokens(i,question))
        except AssertionError:
            record.update(state='too_long')
            atomic(file,record)
            return
        trial=Trial()
        h=int(trial.tip['height'])
        if trial.tip['active']!='false' or (net/str(h+1)).exists():raise RuntimeError('unfinished round')
        record.update(state='running',prompt=question,input=prompt,parent=trial.tip['root'])
        atomic(file,record)
        committing=True
        for step in range(6):
            if step==0:trial.measure('open',20,prompt,120,n=1)
            else:trial.measure('resume',20,n=1)
            row=trial.samples[-1]
            tip=trial.tip
            assert len(trial.job)==20*(step+1) and row['height']==h+step+1
            raw=archive(0,row['height']).read_bytes()
            assert len(raw)<200000 and raw.startswith(b'ARQ_LOCAL_COMMIT_V2')
            text=agree(lambda i:post(i,'detokenize',{'tokens':trial.job})['content'])
            record['blocks'].append(dict(height=row['height'],tx=row['tx'],root=row['root'],
                tokens=row['tokens'],votes=row['votes'],seconds=round(row['seconds'],4),
                certificate=hashlib.sha256(raw).hexdigest()))
            record.update(answer=text,request=tip['request'])
            atomic(file,record)
        assert tip['active']=='false' and check_tip()==tip
        atomic(RUNS/'tip',{'height':h+6,'root':tip['root']})
        record.update(state='done')
        atomic(file,record)
    except Exception:
        if committing:HALT.set()
        record.update(state='halted' if committing else 'failed')
        atomic(file,record)
    finally: LOCK.release()

def serve(obj):
    if type(obj)!=dict:return 400,{}
    kind=obj.get('op')
    if kind=='status':
        return 200,dict(model=MODEL_NAME,chain=chain,sha=MODEL,available=not HALT.is_set(),busy=LOCK.locked())
    if kind=='certificate':
        h=obj.get('height')
        if type(h)!=int or not 145<=h<=9999999:return 404,{}
        if not archive(0,h).is_file() or not all(archive(i,h).is_file() for i in range(4)):return 404,{}
        raw=archive(0,h).read_bytes()
        if len(raw)>200000 or not raw.startswith(b'ARQ_LOCAL_COMMIT_V2'):return 404,{}
        return 200,raw
    token=obj.get('id')
    if not isinstance(token,str) or not re.fullmatch('[0-9a-f]{32}',token):return 400,{}
    path=RUNS/(token+'.json')
    if kind=='read':
        if not path.is_file():return 404,{}
        return 200,json.loads(path.read_text())
    if kind!='submit' or obj.get('consent')!='publish-staging-v1' or obj.get('chain')!=chain:return 400,{}
    question=obj.get('prompt')
    if (not isinstance(question,str) or not question.strip() or len(question.encode())>512
            or any(s in question for s in ('<|','<start_of_turn>','<end_of_turn>','<bos>','<eos>','\0'))):return 400,{}
    digest=hashlib.sha256(question.encode()).hexdigest()
    if path.exists():
        old=json.loads(path.read_text())
        return (200,old) if old['digest']==digest else (409,{})
    if HALT.is_set() or shutil.disk_usage('.').free<40*1024**3:return 503,{}
    if not LOCK.acquire(False):return 429,{}
    started=False
    try:
        if path.exists():return 409,{}
        now=time.time()
        if sum(f.stat().st_mtime>=now-86400 for f in RUNS.glob('*.json'))>=96:return 429,{}
        record=dict(id=token,model=MODEL_NAME,chain=chain,sha=MODEL,created=now,
                    state='tokenizing',digest=digest,blocks=[])
        atomic(path,record)
        threading.Thread(target=write_answer,args=(path,record,question),daemon=False).start()
        started=True
        return 202,dict(id=token,state='tokenizing')
    finally:
        if not started:LOCK.release()

class Local(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(4)
        try:
            code,body=serve(json.loads(self.rfile.readline(8192)))
            if not isinstance(body,bytes):body=json.dumps(body).encode()
        except Exception:code,body=400,b'{}'
        self.wfile.write(str(code).encode()+b'\n'+body)

def main():
    index,expected,digest,anchor=PINS[MODEL_NAME]
    assert __debug__ and spec['index']==index and MODEL==digest and chain==expected
    RUNS.mkdir(mode=0o700,exist_ok=True)
    lock=(RUNS/'lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    tip=check_tip()
    last=json.loads((RUNS/'tip').read_text()) if (RUNS/'tip').exists() else dict(height=144,root=anchor)
    assert int(tip['height'])==last['height'] and tip['root']==last['root'] and tip['active']=='false'
    assert not (net/str(int(tip['height'])+1)).exists()
    for f in RUNS.glob('*.json'):
        rec=json.loads(f.read_text())
        if rec['state'] in ('tokenizing','running'):
            rec['state']='interrupted'
            atomic(f,rec)
    SOCK.unlink(missing_ok=True)
    with workers(),windows(1.55),socketserver.UnixStreamServer(str(SOCK),Local) as server:
        os.chown(SOCK,-1,grp.getgrnam('arq-studio-ipc').gr_gid)
        SOCK.chmod(0o660)
        server.serve_forever()

if __name__=='__main__':main()

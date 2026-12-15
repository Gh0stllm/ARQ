"""Optional Qwen attachment. No signing authority. Called under the fleet submission lock."""
import hashlib, json, os, struct, subprocess, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from guard_health import healthy
from gate import Gate,decode

ROOT=Path('/var/lib/arq-chain')
BIN=Path(os.environ.get('ARQ_BIN','/opt/arq-chain/bin'))/'arq-local-validator'
RUNTIME=Path('/run/arq-q20')
CONFIG=Path('/opt/arq-q20')
MODEL=Path('/opt/arq-qwen/model.gguf')
TAG=b'ARQ_QWEN_STEP_2'
GUARD=Path('/run/arq-qwen-guard/health.json')
CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
SPONSOR='4c00029774a2205b4a37dabcd6ab9c54f4542a1692df284e3f63214b479dbcef'
WIDTH=33554432
V2=Path('/opt/arq-q20-v2')
TUNED='b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea'
gate=None
race=None

def racers():
    global race
    if race is None:
        from race import Race
        race=Race(lambda i,ids,n:decode(RUNTIME,i,ids,n,tuned=True))
    return race


def blob(raw):return struct.pack('<I',len(raw))+raw
def fields(out):return dict(t.split('=',1) for t in out.split() if '=' in t)
def db(i):return ROOT/f'val-{i}/db'
def profile():
    return fields(subprocess.check_output([BIN,'ai-view',db(0)],text=True,timeout=.2))
def prepare(payments,tip):
    if tip['chain']!=CHAIN or not payments.startswith(b'ARQ_TRANSFER_BATCH_V1'):
        return None
    height=int(tip['height'])+1
    safety=json.loads(GUARD.read_bytes())
    if (safety['height']!=height-1 or safety['block']['root']!=tip['root'] or not healthy(safety)
        or not 0<=time.time()-safety['published']<6):
        return None
    state=profile()
    if state['root']!=tip['root'] or state['height']!=tip['height']:
        return None
    part=int(state['parts'])
    header=TAG+bytes.fromhex(CHAIN)+struct.pack('<Q',height)+bytes.fromhex(tip['root'])
    if part<34:
        if not (CONFIG/'upload').is_file():return None
        with MODEL.open('rb') as f:
            f.seek(WIDTH*part)
            data=f.read(WIDTH)
        if hashlib.sha3_256(data).hexdigest()!=(CONFIG/'qwen_chunks.txt').read_text().splitlines()[part]:
            raise ValueError('wrong model image')
        return header+bytes([2,part])+data+blob(payments),None
    updated=int(state.get('updated',0))
    if updated<11 and (V2/'upgrade').is_file() and state.get('active')!='true':
        if (ROOT.parent/'arq-qwen-sponsor/pending').exists():return None
        index=22+updated
        with (V2/'candidate.gguf').open('rb') as f:
            f.seek(WIDTH*index)
            data=f.read(WIDTH)
        if hashlib.sha3_256(data).hexdigest()!=(V2/'qwen_tuned_chunks.txt').read_text().splitlines()[index]:
            raise ValueError('wrong tuned chunk')
        return header+bytes([2,34+updated])+data+blob(payments),None
    if updated not in (0,11) or not (CONFIG/'execute').is_file():return None
    if (updated==11 and state.get('active')=='false'
        and not Path('/var/lib/arq-qwen-sponsor/pending').exists()
        and Path('/opt/arq-wa-80520/upload').is_file()):
        # The existing receipt batch takes precedence over weight publication.
        with os.scandir('/var/lib/arq-qwen-receipts') as queue:
            if any(len(item.name) == 64 and item.is_file(follow_symlinks=False) for item in queue):
                return None
        from weight_upload import attach
        return attach(header,state,payments)
    return job(header,state,payments)

def job(header,state,payments):
    global gate
    tuned=state.get('updated')=='11'
    if state.get('active')=='true':
        prompt=list(map(int,state['prompt'].split(',')))
        prior=list(map(int,state['tokens'].split(',')))
        op=bytes([5 if tuned else 1])+bytes.fromhex(state['request'])+bytes([len(prior)])
        n=min(20,int(state['limit'])-len(prior))
    else:
        path=Path('/var/lib/arq-qwen-sponsor/pending')
        if not path.is_file():return None
        call=path.read_bytes()
        if (not 3480<=len(call)<=3900 or call[34:66].hex()!=SPONSOR or call[167:182]!=b'ARQ_QWEN_OPEN_1'
            or hashlib.sha3_256(call).hexdigest()==state.get('request')):return None
        if (call[115:147].hex()==TUNED)!=tuned:return None
        prompt=list(struct.unpack_from('<%dI'%call[183],call,184))
        prior=[]
        op=bytes([0])+blob(call)
        n=min(20,call[182])
    if tuned:
        key=state['request'] if prior else hashlib.sha3_256(call).hexdigest()
        run=racers().prepare(key,prompt+prior,n,bool(prior))
        tokens=run.ready(int(state['height'])+1)
        if tokens is None:return None
    else:
        if gate is None:gate=Gate(RUNTIME)
        gate.prepare(prompt+prior,n)
        tokens,status=gate.select(prompt+prior,n,time.monotonic()+.03)
        if status!='ready':return None
    return header+op+bytes([n])+blob(payments),struct.pack('<%dI'%n,*tokens).hex()

def choose(payments,tip):
    """Return one unsigned proposal only after the read-only previews agree."""
    try:
        prepared=prepare(payments,tip)
        if not prepared:return None
        data,output=prepared
        with tempfile.NamedTemporaryFile(dir=ROOT) as candidate:
            candidate.write(data)
            candidate.flush()
            def check(i):
                return fields(subprocess.check_output([BIN,'preview-batch',db(i),candidate.name],
                    env=dict(os.environ,ARQ_PREVIEW_SEAT=str(i)),stderr=subprocess.DEVNULL,
                    timeout=.45 if output is not None else .95,text=True))
            with ThreadPoolExecutor(max_workers=4) as pool:
                results=list(pool.map(check,range(4)))
        preview=results[0]
        if (any(p!=preview for p in results)
            or preview['tx']!=hashlib.sha3_256(data).hexdigest()
            or int(preview['height'])!=int(tip['height'])+1 or preview['success']!='true'
            or preview['output']!=(output or '')):
            raise ValueError('inconsistent unsigned Qwen preview')
        return data,preview
    except (OSError,ValueError,IndexError,KeyError,RuntimeError,struct.error,subprocess.SubprocessError) as e:
        print('Deferring Qwen before voting',type(e).__name__,flush=True)
        return None

def warm():
    if not (CONFIG/'execute').is_file():return
    state=profile()
    if state.get('active')=='true':
        prompt=list(map(int,state['prompt'].split(',')))
        output=list(map(int,state['tokens'].split(',')))
        n=min(20,int(state['limit'])-len(output))
        if state.get('updated')=='11':
            racers().prepare(state['request'],prompt+output,n,True)
        elif gate is not None:
            gate.prepare(prompt+output,n)

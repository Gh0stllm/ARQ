"""CPU replay of published Contabo prompts, including cache-loss continuations."""
import hashlib
import http.client
import json
import os
import platform
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT/'ops/qwen/consensus/evidence'
sys.path.insert(0,str(ROOT/'ops/qwen/consensus'))
sys.path.insert(0,str(ROOT/'crates/state/src'))
from report import read, outputs, MODEL
from qwen_decode import decode

def log(**fields):
    print(json.dumps(fields,separators=(',',':')),flush=True)

def replay():
    prompts = outputs(read(DATA/'confirm.jsonl'))
    mismatches = 0
    checked = 0
    for i,(prompt,expected) in enumerate(prompts.items()):
        for pos in range(0,len(expected),20):
            # Teacher forcing isolates the first wrong step. Never treat later
            # matches as repairing a divergent earlier state.
            prefix = list(prompt) + expected[:pos]
            want = expected[pos:pos+20]
            start = time.monotonic()
            got = decode(0,prefix,len(want))
            wrong = next((k for k,(a,b) in enumerate(zip(want,got)) if a!=b),None)
            checked += 1
            mismatches += int(wrong is not None)
            log(job=i,cursor=pos,elapsed=round(time.monotonic()-start,6),ids=got,
                first_difference=None if wrong is None else [pos+wrong,want[wrong],got[wrong]])
    log(slices=checked,divergent=mismatches)
    return int(mismatches!=0)

def main(server, model):
    with open(model,'rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=MODEL:
            raise ValueError('model digest mismatch')
    log(arch=platform.machine(),platform=sys.platform,model=MODEL,
        server=hashlib.sha256(Path(server).read_bytes()).hexdigest())
    c = http.client.HTTPConnection('127.0.0.1',17400,timeout=1)
    try:
        c.connect()
    except ConnectionRefusedError:
        pass
    else:
        raise RuntimeError('replay port busy')
    finally:
        c.close()
    proc = subprocess.Popen([server,'-m',model,'--host','127.0.0.1','--port','17400',
        '-np','1','-t','1','-tb','1','-c','512','-ngl','0','-ub','1','--cache-ram','0',
        '--no-warmup','--cache-prompt','--no-context-shift','--no-webui'],
        env=dict(os.environ,OMP_NUM_THREADS='1'),stdout=sys.stderr)
    try:
        for _ in range(240):
            if proc.poll() is not None:
                raise RuntimeError('runtime exited early')
            c = http.client.HTTPConnection('127.0.0.1',17400,timeout=1)
            try:
                c.request('GET','/health')
                if c.getresponse().status==200:
                    return replay()
            except OSError:
                pass
            finally:
                c.close()
            time.sleep(.2)
        raise TimeoutError('runtime unavailable')
    finally:
        proc.terminate()
        try:
            proc.wait(5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()

if __name__=='__main__':
    sys.exit(main(*sys.argv[1:]))

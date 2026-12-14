"""Measure independent cold-prefix recomputation, with four workers on one live host."""
import concurrent.futures
import hashlib
import http.client
import json
import os
from pathlib import Path
import subprocess
import time

ROOT = Path('/opt/arq-models-v1')
RUNTIME = 'cadf98b72412985bf5504a512f158d7e422a14db81c07c1d14e0b55b8de81527'
PINS = {'gemma':'04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19',
        'phi':'88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a'}


def check(path, digest):
    with path.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
            raise ValueError('artifact mismatch')


def rpc(seat, method, data=None):
    c=http.client.HTTPConnection('127.0.0.1',18400+seat,timeout=25)
    try:
        if data is None:
            c.request('GET','/'+method)
        else:
            c.request('POST','/'+method,json.dumps(data),{'Content-Type':'application/json'})
        r=c.getresponse()
        if r.status != 200:
            raise RuntimeError('worker busy or unavailable')
        return json.loads(r.read(65536))
    finally:
        c.close()


def decode(seat, ids, count):
    r=rpc(seat,'completion',dict(prompt=ids,n_predict=count,temperature=0,top_k=1,repeat_penalty=1,
        seed=42,cache_prompt=False,stream=False,return_tokens=True,ignore_eos=True,id_slot=0))
    if r['truncated'] or r['stop_type']!='limit' or len(r['tokens'])!=count or r['tokens_predicted']!=count:
        raise ValueError('incomplete result')
    return r['tokens']


def measure(model, sequential=False):
    image=ROOT/(model+'.gguf')
    check(image,PINS[model])
    original=Path('/opt/arq-qwen/runtime/llama-server').is_file()
    base=Path('/opt/arq-qwen' if original else '/opt/arq-studio')
    runtime=base/('runtime' if original else 'llama-b13171')
    check(runtime/'llama-server',RUNTIME)
    procs=[]
    try:
        for seat in range(4):
            procs.append(subprocess.Popen([runtime/'llama-server','-m',image,'--host','127.0.0.1',
                '--port',str(18400+seat),'-np','1','-t','1','-tb','1','-c','512','-ngl','0',
                '--cache-ram','0','--no-warmup','--no-cache-prompt','--no-context-shift','--no-webui'],
                env=dict(OMP_NUM_THREADS='1',LD_LIBRARY_PATH=f'{runtime}:{base}/deps/usr/lib/x86_64-linux-gnu'),
                stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
        for i,p in enumerate(procs):
            for _ in range(300):
                if p.poll() is not None:
                    raise RuntimeError('worker stopped')
                try:
                    if rpc(i,'health')['status']=='ok':
                        break
                except (OSError,RuntimeError):
                    time.sleep(.1)
            else:
                raise RuntimeError('worker startup timed out')
        text='Explain why the sky is blue.'
        message=('<bos><start_of_turn>user\n'+text+'<end_of_turn>\n<start_of_turn>model\n'
                 if model=='gemma' else '<|user|>'+text+'<|end|><|assistant|>')
        ids=rpc(0,'tokenize',dict(content=message,parse_special=True,add_special=False))['tokens']
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            if sequential:
                for step in range(4):
                    start=time.monotonic()
                    outputs=list(pool.map(lambda i:decode(i,ids,20),range(4)))
                    elapsed=time.monotonic()-start
                    print(json.dumps(dict(model=model,prefix=ids,count=20,seconds=round(elapsed,4),outputs=outputs)),flush=True)
                    if len(set(map(tuple,outputs)))!=1:
                        return
                    ids=ids+outputs[0]
                return
            for length,count in [(len(ids),1),(len(ids),4),(32,1),(64,1),(128,1),(199,1)]:
                prefix=(ids*32)[:length]
                start=time.monotonic()
                outputs=list(pool.map(lambda i:decode(i,prefix,count),range(4)))
                elapsed=time.monotonic()-start
                print(json.dumps(dict(model=model,prefix=prefix,count=count,seconds=round(elapsed,4),outputs=outputs)),flush=True)
                time.sleep(1)
    finally:
        for p in procs:
            p.terminate()
        for p in procs:
            p.wait(timeout=8)


if __name__=='__main__':
    for name in PINS:
        measure(name,os.environ.get("ARQ_NEXT_SLICE")=="1")

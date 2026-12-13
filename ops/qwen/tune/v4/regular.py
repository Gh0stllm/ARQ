"""Exercise the regular chat template locally. No signer, cookies, on-chain writes or live service."""
from contextlib import contextmanager
from pathlib import Path
import json
import http.client
import socket
import subprocess
import sys
import time

folder = Path(__file__).resolve().parent
sys.path[:0] = [str(folder.parents[1]), str(folder.parent)]
import chat
import layer
from image import sha
from evaluate import tests

@contextmanager
def server(binary, model):
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port = s.getsockname()[1]
    proc = subprocess.Popen([binary,'-m',model,'--host','127.0.0.1','--port',str(port),'-np','1','-t','2','-tb','2',
                             '-c','1024','-ngl','0','--cache-ram','0','--no-warmup','--no-cache-prompt',
                             '--no-context-shift','--no-webui'], stdout=sys.stderr)
    def query(data=None):
        conn = http.client.HTTPConnection('127.0.0.1',port,timeout=90)
        try:
            if data is None:
                conn.request('GET','/health')
            else:
                conn.request('POST','/completion',json.dumps(data),{'Content-Type':'application/json'})
            reply = conn.getresponse()
            if reply.status!=200:
                raise RuntimeError(reply.status)
            return json.load(reply)
        finally:
            conn.close()
    try:
        for _ in range(160):
            if proc.poll() is not None:
                raise RuntimeError('local server stopped')
            try:
                if query().get('status')=='ok':
                    break
            except (OSError,RuntimeError):
                time.sleep(.25)
        else:
            raise TimeoutError('local server not ready')
        yield query
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()

def run(binary, model, *, user_only=False):
    digest = sha(model)
    if digest not in (layer.MODEL,json.loads((folder/'candidate/manifest.json').read_text())['model']):
        raise ValueError('unexpected model')
    cases = [(name,q) for src in ['testset.txt','fresh.txt','v3/holdout.txt']
             for name,q,_ in tests(src) if name in ('mode','guard','reverse','random_fact','random_math',
             'w_guard_single','w_owner','w_length','b_in','b_exit','b_both','b_reversal')]
    with server(binary,model) as post:
        for name, question in cases:
            prompt = chat.format_chat([question])
            if user_only:
                prompt = prompt[prompt.index('<|im_start|>user\n'):]
            result = post(dict(layer.PARAMS,prompt=prompt))
            print(json.dumps(dict(case=name,model=digest,question=question,text=result['content'],
                                  prompt=prompt, count=result['tokens_predicted'])),flush=True)

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('binary',type=Path)
    parser.add_argument('model',type=Path)
    parser.add_argument('--user-only',action='store_true')
    run(**vars(parser.parse_args()))

"""Run the same short questions against the two production images without submitting a prompt."""
import hashlib
import http.client
import json
import re
import subprocess
import time
from pathlib import Path

ROOT = Path('/opt/arq-qwen')
MODELS = {
    'base': ('/opt/arq-q20/archive.gguf', 'b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'),
    'tuned': ('/opt/arq-q20-v2/archive.gguf', 'b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea'),
}
SYSTEM = ("You are Qwen, an AI model hosted on ARQ’s dedicated AI layer. Answer directly in one or two sentences, "
          "within 70 words. If unsure, say so. You cannot read live data, accounts or wallets."
          " This is off-chain browser-encrypted chat. The inference server sees the message. No public receipt is created.")
QUESTIONS = [('What is 3 plus 4? Reply with the number only.', '7'),
             ('What is 12 minus 5?', '7'), ('Calculate 8 times 9.', '72'),
             ('What is 64 divided by 8?', '8'), ('What is 15% of 200?', '30'),
             ('Add 37 and 45.', '82'), ('How many seconds are in 3 minutes?', '180'),
             ('What is the first prime number after 10?', '11'),
             ('Name the capital of Japan.', 'Tokyo'), ('What is the chemical formula for water?', 'H2O'),
             ('Which planet is closest to the Sun?', 'Mercury'), ('What is the opposite of north?', 'south')]


def call(data=None):
    conn = http.client.HTTPConnection('127.0.0.1', 17670, timeout=22)
    try:
        if data:
            conn.request('POST', '/completion', json.dumps(data), {'Content-Type': 'application/json'})
        else:
            conn.request('GET', '/health')
        r = conn.getresponse()
        if r.status != 200:
            raise RuntimeError(r.status)
        return json.loads(r.read(131072))
    finally:
        conn.close()


def check(name, file, sha):
    with open(file,'rb') as f:
        digest = hashlib.file_digest(f,'sha256').hexdigest()
    if digest != sha:
        raise ValueError('image digest mismatch')
    proc = subprocess.Popen([ROOT/'runtime/llama-server','-m',file,'--host','127.0.0.1','--port','17670',
        '-np','1','-t','1','-tb','1','-c','1024','-ngl','0','--cache-ram','0','--no-warmup',
        '--no-cache-prompt','--no-context-shift','--no-webui'],
        env=dict(OMP_NUM_THREADS='1',LD_LIBRARY_PATH=f'{ROOT}/runtime:{ROOT}/deps/usr/lib/x86_64-linux-gnu'),
        stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(200):
            if proc.poll() is not None:
                raise RuntimeError('engine exited')
            try:
                if call()['status']=='ok':
                    break
            except (OSError,RuntimeError):
                time.sleep(.1)
        for label,system in [('private',SYSTEM),('public','')]:
            for prompt,expected in QUESTIONS:
                opening = f'<|im_start|>system\n{system}<|im_end|>\n' if system else ''
                text = opening + f'<|im_start|>user\n{prompt}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
                answer = call(dict(prompt=text,n_predict=32,temperature=0,top_k=1,seed=42,repeat_penalty=1,
                                   cache_prompt=False,stream=False,stop=['<|im_start|>','<|im_end|>']))['content'].strip()
                hit = bool(re.search(r'\b'+re.escape(expected)+r'\b',answer,re.I))
                print(json.dumps(dict(model=name,sha256=sha,template=label,question=prompt,expected=expected,
                                      answer=answer,contains_expected=hit)),flush=True)
    finally:
        proc.terminate()
        proc.wait(timeout=10)


if __name__=='__main__':
    for model, entry in MODELS.items():
        check(model,*entry)

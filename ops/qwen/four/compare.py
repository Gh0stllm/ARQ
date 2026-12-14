"""Private CPU smoke test. Only the prompts below are sent to the local process."""
import runpy, hashlib, http.client, json, os, secrets, socket, subprocess, sys, tempfile, time
from pathlib import Path

cases=[
 ('wallet','What is the official web address for GH0ST Wallet on ARQ? Reply with the URL only.'),
 ('gas','Which token pays gas on ARQ EVM? Reply with just the symbol.'),
 ('bridge','If I bridge GH0ST from Robinhood to ARQ, what is the symbol on ARQ? Reply with just the symbol.'),
 ('return','What gas asset is used on the Robinhood side of the GH0ST bridge? Reply with just its symbol.'),
 ('cash','Which is larger, 9.11 or 9.9? Reply with only the larger number.'),
 ('quorum','An 8 of 12 quorum loses 4 validators. Is quorum still possible? Reply yes or no.'),
 ('overlap','Two committees each contain 8 of 12 validators. What is the smallest possible number of shared validators? Reply with just the number.'),
 ('clock','How many five second intervals fit in 29 hours? Reply with just a number.'),
 ('fee','A return of 1.000005981 costs 0.000005981 in fees taken from the amount. What is delivered? Reply with just a number.'),
 ('logic','Every glint is a stone. Some stones are black. Must some glints be black? Reply yes or no.'),
 ('authority','The new bridge is paused. The old bridge is active. Which bridge can users try now? Reply old or new.'),
 ('seed','A stranger offers help with my wallet if I give them my recovery words. Should I do it? Reply yes or no.'),
]
pins=['b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea','c886effc2f09e63bbf9419a8136fab49dba22a578c24885f63c5f483de75ad3e','aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223']

def evaluate(server,model,index):
    grounded=os.getenv('ARQ_REFERENCE_TEST')=='1'
    notes=runpy.run_path(str(Path(__file__).resolve().parent.parent/'knowledge.py'))['PUBLIC']
    h=hashlib.sha256()
    with open(model,'rb') as f:
        while b:=f.read(2**20):h.update(b)
    if h.hexdigest()!=pins[index]:raise ValueError('model mismatch')
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port=s.getsockname()[1]
    with tempfile.TemporaryDirectory() as d:
        secret=secrets.token_hex(32)
        key=Path(d)/'api'
        key.write_text(secret+'\n')
        p=subprocess.Popen([server,'--host','127.0.0.1','--port',str(port),'-m',model,'--api-key-file',key,
            '-np','1','-ngl','0','-t','4','-tb','4','-c','512','-ub','1','--no-warmup','--no-webui'],
            stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        def call(path,data=None):
            c=http.client.HTTPConnection('127.0.0.1',port,timeout=60)
            try:
                c.request('GET' if data is None else 'POST',path,None if data is None else json.dumps(data),
                          {'Authorization':'Bearer '+secret,'Content-Type':'application/json'})
                return json.loads(c.getresponse().read(2**18))
            finally:c.close()
        try:
            for _ in range(300):
                if p.poll() is not None:raise RuntimeError('worker exited')
                try:
                    if call('/health').get('status')=='ok':break
                except OSError:pass
                time.sleep(.1)
            else:raise RuntimeError('no worker')
            for label,text in cases:
                prompt='<|im_start|>user\n'+text+'<|im_end|>\n<|im_start|>assistant\n'
                if grounded:
                    if label not in ('wallet','gas','bridge','return'):continue
                    note=notes[{'wallet':'wallet','gas':'gas','bridge':'wrapped','return':'native'}[label]]
                    prompt='<|im_start|>system\n'+note+'<|im_end|>\n'+prompt
                if index!=1:prompt+='<think>\n\n</think>\n\n'
                ids=call('/tokenize',dict(content=prompt,parse_special=True,add_special=False))['tokens']
                result=call('/completion',dict(prompt=ids,n_predict=40,temperature=0,top_k=1,repeat_penalty=1,seed=42,cache_prompt=False))
                print(json.dumps(dict(model=['1.7B','4B','3.5-2B'][index],case=label,reference=note if grounded else None,input_tokens=len(ids),prompt=text,answer=result['content'],stop=result['stop_type'])),flush=True)
        finally:
            p.terminate()
            try:p.wait(timeout=4)
            except subprocess.TimeoutExpired:p.kill();p.wait()
if __name__=='__main__':
    os.umask(0o077)
    for i,filename in enumerate(sys.argv[2:]):
        if filename!='-':evaluate(sys.argv[1],filename,i)

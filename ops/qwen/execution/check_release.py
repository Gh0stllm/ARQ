"""Use a recent public snapshot and the next committed payment. No signing access."""
from pathlib import Path
from types import SimpleNamespace
import os,sys,struct,json,time,subprocess,hashlib,shutil
import q20_producer as q, qwen_execution as projection
from proof_archive import unpack
from concurrent.futures import ThreadPoolExecutor
root=Path.cwd()
view=Path('/var/lib/arq-public/view')
q.ROOT=root
q.BIN=root/'arq-local-validator'
q.CONFIG=root
q.GUARD=root/'health'
(root/'upload').touch()
def cmd(*args):return q.fields(subprocess.check_output(args,text=True,timeout=6))
for i in range(4):
    q.db(i).mkdir(parents=True)
for _ in range(8):
    snapshot=(view/'snapshot').read_bytes()
    for i in range(4):(q.db(i)/'snapshot').write_bytes(snapshot)
    tip=cmd('./arq-node','status',q.db(0))
    h=int(tip['height'])+1
    path=view/f'blocks/{h}.json'
    for _ in range(80):
        if path.exists():break
        time.sleep(.1)
    info=json.loads(path.read_bytes())
    cert=(view/f'archives/{h}.commit').read_bytes()
    assert hashlib.sha256(cert).hexdigest()==info['archive_sha256']
    payments,votes=unpack(cert,h)
    if payments.startswith(b'ARQ_TRANSFER_BATCH_V1'):break
else:raise RuntimeError('no usable batch')
(root/'base').write_bytes(payments)
assert cmd(q.BIN,'preview-batch',q.db(0),'base')['root']==info['root']
test=dict(height=h-1,block=dict(root=tip['root'],votes=4),published=time.time())
q.GUARD.write_text(json.dumps(test))
start=time.monotonic()
data,record=q.choose(payments,tip)
t=time.monotonic()-start
assert int(record['gas'])==int(info['fee'])
plain,step=projection.split(data,tip['chain'],h,record)
assert plain==payments and step['kind']=='archive' and step['part']==0
assert step['sha3']==(root/'qwen_chunks.txt').read_text().splitlines()[0]
assert step['parent']==tip['root']
assert record['root']!=info['root']
# Reusing an old guard report must disable proposal selection.
test['height']-=1
q.GUARD.write_text(json.dumps(test))
assert q.choose(payments,tip) is None
print(json.dumps(dict(height=h,original=info['root'],simulated=record['root'],gas=record['gas'],preview_s=t,bytes=len(data))))

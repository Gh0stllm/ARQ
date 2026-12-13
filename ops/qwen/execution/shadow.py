"""Compare a real public payment against a hypothetical first model chunk on a private snapshot."""
import hashlib,json,time,subprocess,struct
from pathlib import Path
view=Path('/var/lib/arq-public/view')
def run(tool,*args):
    out=subprocess.check_output([tool,*args],timeout=15,text=True)
    return dict(k.split('=',1) for k in out.split() if '=' in k)
for _ in range(6):
    snapshot=(view/'snapshot').read_bytes()
    Path('snapshot').write_bytes(snapshot)
    status=run('./arq-node','status','.')
    h=int(status['height'])+1
    block=view/f'blocks/{h}.json'
    for _ in range(80):
        if block.exists():break
        time.sleep(.1)
    info=json.loads(block.read_bytes())
    archive=(view/f'archives/{h}.commit').read_bytes()
    assert info['archive_sha256']==hashlib.sha256(archive).hexdigest()
    assert len(archive)>39 and archive[:19]==b'ARQ_LOCAL_COMMIT_V2'
    body=archive[39:39+int.from_bytes(archive[35:39],'little')]
    if body.startswith(b'ARQ_TRANSFER_BATCH_V1') and h>=62060:
        break
else: raise RuntimeError('no suitable snapshot')
def preview(body):
    Path('proposal').write_bytes(body)
    r=run('./arq-local-validator','preview-batch','.','proposal')
    assert r['tx']==hashlib.sha3_256(body).hexdigest() and int(r['height'])==h
    assert r['success']=='true'
    return r
a=preview(body)
assert a['root']==info['root'] and int(a['gas'])==int(info['fee'])
start=time.monotonic()
with Path('/opt/arq-qwen/model.gguf').open('rb') as f:chunk=f.read(2**25)
trial=b'ARQ_QWEN_STEP_2'+bytes.fromhex(status['chain'])+struct.pack('<Q',h)+bytes.fromhex(status['root'])+bytes([2,0])+chunk+struct.pack('<I',len(body))+body
b=preview(trial)
assert a['gas']==b['gas'] and a['root']!=b['root']
assert Path('snapshot').read_bytes()==snapshot
print(json.dumps(dict(public_height=h,public_root=a['root'],shadow_root=b['root'],fee=a['gas'],bytes=len(trial),preview_s=time.monotonic()-start)))

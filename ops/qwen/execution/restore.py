"""Rebuild the pinned Qwen image from signed ARQ model blocks, with no signing credentials."""
from pathlib import Path
import sys, hashlib, json, os, struct, subprocess
sys.path.insert(0,'/opt/arq-public')
from proof_archive import unpack, read_cert
from qwen_execution import SIZE,WIDTH,MODEL,split

ROOT=Path('/opt/arq-q20')
VIEW=Path('/var/lib/arq-public/view')
CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
ROSTER='f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a'

def read(path):
    return json.loads((VIEW/path).read_bytes())

def verify(h):
    row=read(f'blocks/{h}.json')
    parent=read(f'blocks/{h-1}.json')
    if row['height']!=h or row['chain']!=CHAIN or row['seats']!=[0,1,2,3] or not row['success']:
        raise ValueError('chain or roster mismatch')
    cert=read_cert(VIEW/f'archives/{h}.commit')
    if hashlib.sha256(cert).hexdigest()!=row['archive_sha256']:
        raise ValueError('certificate mismatch')
    body,votes=unpack(cert,h)
    expected=(bytes.fromhex(CHAIN+ROSTER)+struct.pack('<Q',h)+cert[27:35]+bytes.fromhex(parent['root'])
              +hashlib.sha3_256(body).digest()+bytes.fromhex(row['root'])+struct.pack('<QB',int(row['fee']),1))
    subprocess.run(['/opt/arq-qwen/ops/qwen/ai-certificate','mainnet','/opt/arq-cat5/public'],
                   input=expected+b''.join(votes[i] for i in range(4)),check=True,timeout=5)
    return row,body

def restore():
    manifest=(ROOT/'qwen_chunks.txt').read_text().splitlines()
    if len(manifest)!=34:raise ValueError('manifest size')
    path=ROOT/'archive.gguf.next'
    prev=0
    with path.open('xb') as output:
        for part,digest in enumerate(manifest):
            record=read(f'inference/part-{part}.json')
            h=record['height']
            if h<=prev or h>read('head.json')['height']:raise ValueError('order')
            row,data=verify(h)
            _,info=split(data,CHAIN,h,{})
            if (info!=row['qwen_execution'] or info['part']!=part or info['sha3']!=digest
                or info['kind']!='archive' or record['body_id']!=hashlib.sha3_256(data).hexdigest()):
                raise ValueError('wrong signed image')
            output.write(memoryview(data)[89:89+info['size']])
            prev=h
            print(part,h,flush=True)
        output.flush()
        os.fsync(output.fileno())
    with path.open('rb') as f:
        if path.stat().st_size!=SIZE or hashlib.file_digest(f,'sha256').hexdigest()!=MODEL:
            raise ValueError('model digest mismatch')
    path.chmod(0o444)
    path.replace(ROOT/'archive.gguf')
    print('verified',MODEL,SIZE,flush=True)
if __name__=='__main__':restore()

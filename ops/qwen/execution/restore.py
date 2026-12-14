"""Rebuild the pinned Qwen image from signed ARQ model blocks, with no signing credentials."""
from pathlib import Path
import sys, hashlib, json, os, struct, subprocess
sys.path.insert(0,'/opt/arq-public')
from proof_archive import unpack, read_cert, profile
from qwen_execution import SIZE,WIDTH,MODEL,TUNED,split

ROOT=Path('/opt/arq-q20')
VIEW=Path('/var/lib/arq-public/view')
CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
ROSTER='f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a'

def read(path):
    return json.loads((VIEW/path).read_bytes())

def verify(h):
    row=read(f'blocks/{h}.json')
    parent=read(f'blocks/{h-1}.json')
    total,threshold,roster,anchor=profile(h)
    if row['height']!=h or row['chain']!=CHAIN or not row['success'] or (anchor and parent['root']!=anchor):
        raise ValueError('chain or roster mismatch')
    cert=read_cert(VIEW/f'archives/{h}.commit')
    if hashlib.sha256(cert).hexdigest()!=row['archive_sha256']:
        raise ValueError('certificate mismatch')
    body,votes=unpack(cert,h)
    if (row['seats']!=sorted(votes) or cert[39+len(body)]!=row['votes']
        or (total==4 and (len(votes)!=4 or row['votes']!=4))
        or (total==12 and (row.get('roster')!=roster or row.get('quorum')!=threshold
                           or row.get('validator_count')!=total))):
        raise ValueError('wrong certified roster')
    command=(['mainnet','/opt/arq-cat5/public'] if total==4 else
             ['successor','/opt/arq-cat5/successor-category.bin',str(len(votes))])
    expected=(bytes.fromhex(CHAIN+roster)+struct.pack('<Q',h)+cert[27:35]+bytes.fromhex(parent['root'])
              +hashlib.sha3_256(body).digest()+bytes.fromhex(row['root'])+struct.pack('<QB',int(row['fee']),1))
    subprocess.run(['/opt/arq-qwen/ops/qwen/ai-certificate',*command],
                   input=expected+b''.join(votes[i] for i in sorted(votes)),check=True,timeout=5)
    return row,body

def restore(tuned=False):
    dest=Path('/opt/arq-q20-v2') if tuned else ROOT
    target=TUNED if tuned else MODEL
    manifest=(dest/('qwen_tuned_chunks.txt' if tuned else 'qwen_chunks.txt')).read_text().splitlines()
    if len(manifest)!=34:raise ValueError('manifest size')
    path=dest/'archive.gguf.next'
    prev=0
    with path.open('xb') as output:
        for part,digest in enumerate(manifest):
            replacement=tuned and 22<=part<=32
            prefix='v2-' if replacement else ''
            record=read(f'inference/{prefix}part-{part}.json')
            h=record['height']
            if tuned and part==33:prev=0  # inherited base tail predates the replacement range
            if h<=prev or h>read('head.json')['height']:raise ValueError('order')
            row,data=verify(h)
            _,info=split(data,CHAIN,h,{})
            if (info['model']!=(TUNED if replacement else MODEL) or info!=row['qwen_execution'] or info['part']!=part or info['sha3']!=digest
                or info['kind']!='archive' or record['body_id']!=hashlib.sha3_256(data).hexdigest()):
                raise ValueError('wrong signed image')
            output.write(memoryview(data)[89:89+info['size']])
            prev=h
            print(part,h,flush=True)
        output.flush()
        os.fsync(output.fileno())
    with path.open('rb') as f:
        if path.stat().st_size!=SIZE or hashlib.file_digest(f,'sha256').hexdigest()!=target:
            raise ValueError('model digest mismatch')
    path.chmod(0o444)
    path.replace(dest/'archive.gguf')
    print('verified',target,SIZE,flush=True)
if __name__=='__main__':restore(sys.argv[1:]==['--tuned'])

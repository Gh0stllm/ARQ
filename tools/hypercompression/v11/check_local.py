"""Validate a local subset against v10 without accessing live services."""
from pathlib import Path
from hashlib import sha256
import struct,subprocess,sys
binfile,transition,source,expected=map(Path,sys.argv[1:])
idx=(expected/'index.bin').read_bytes()
rows=(expected/'checked.rows').read_bytes()
if sha256(idx).hexdigest()!='a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e' or sha256(rows).hexdigest()!='a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4':
    raise ValueError('unpinned inputs')
jobs=[]
for h in range(1,100001):
    path=source/('early/'+str(h) if h<=154 else f'archives/{h}.commit')
    if not path.is_file():continue
    raw=path.read_bytes()
    if struct.pack('<II32s',h,len(raw),sha256(raw).digest())!=idx[(h-1)*40:h*40]:
        raise ValueError(h)
    jobs.append((h,path))
if not jobs:raise ValueError('no data')
total=legacy=dual=0
for i in range(0,len(jobs),256):
    batch=jobs[i:i+256]
    lines=subprocess.check_output([binfile,transition,'sample',*[f'{h}:{f}' for h,f in batch]],text=True).splitlines()[1:]
    if len(lines)!=len(batch):raise ValueError('incomplete')
    for (h,_),line in zip(batch,lines):
        if bytes.fromhex(line)!=rows[(h-1)*72:h*72]:raise ValueError(h)
        m,n=struct.unpack_from('<HH',rows,h*72-4)
        legacy+=bin(m).count('1')
        dual+=bin(n).count('1')
        total+=1
    print('verified',total,'last height',batch[-1][0],'legacy',legacy,'paired',dual,flush=True)

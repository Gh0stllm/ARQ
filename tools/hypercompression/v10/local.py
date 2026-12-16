"""Only compare local files against the fixed v9 index. No networking."""
import hashlib,struct,sys,subprocess
from pathlib import Path
exe,cert,base=map(Path,sys.argv[1:])
idx=(base/'index.bin').read_bytes()
if hashlib.sha256(idx).hexdigest()!='a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e':raise ValueError('index')
total=0;cnt=0;legacy=0
jobs=[]
for h in range(1,100001):
 p=base/'history'/('early/'+str(h) if h<=154 else f'archives/{h}.commit')
 if not p.exists():continue
 raw=p.read_bytes()
 if struct.unpack_from('<II32s',idx,40*(h-1))!=(h,len(raw),hashlib.sha256(raw).digest()):raise ValueError(h)
 jobs.append(str(h)+':'+str(p))
for i in range(0,len(jobs),256):
 data=subprocess.check_output([exe,cert,'sample',*jobs[i:i+256]],text=True)
 for line in data.splitlines()[1:]:
    h,k,n,root=line.split()
    legacy+=int(k);cnt+=int(n);total+=1
 print('checked',total,'last',h,'legacy',legacy,'paired',cnt,flush=True)

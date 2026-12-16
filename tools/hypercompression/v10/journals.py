"""Derive verifier expectations from a completed, trusted native audit."""
import sys,hashlib,struct
from pathlib import Path
d=Path(sys.argv[1])
idx=(d/'index.bin').read_bytes()
rows=(d/'checked.rows').read_bytes()
sha=lambda b:hashlib.sha256(b).digest()
if len(rows)!=7200000 or sha(idx).hex()!='a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e':raise ValueError('input')
if sha(rows).hex()!='a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4':raise ValueError('audit digest')
out=[]
for s in range(10):
 x=idx[s*400000:(s+1)*400000]
 r=rows[s*720000:(s+1)*720000]
 a=b=t=0
 for i in range(10000):
    h,n=struct.unpack_from('<II',x,i*40)
    j,p,q,m,k=struct.unpack_from('<I32s32sHH',r,i*72)
    if h!=s*10000+i+1 or h!=j or (h>1 and p!=prev):raise ValueError(h)
    prev=q
    a+=bin(m).count('1')
    b+=bin(k).count('1')
    t+=n
 print(s+1,a,b,t,file=sys.stderr)
 out.append(struct.pack('<IIIIIQ',0x41514c48,10,s,a,b,t)+r[4:36]+prev+sha(x)+sha(r))
print('const EXPECTED: [[u8;156];10] = [')
for journal in out: print(str(list(journal))+',')
print('];')

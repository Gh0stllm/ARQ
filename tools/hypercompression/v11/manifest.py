"""Derive the expected recursive root independently from the v10 records."""
import sys,struct,hashlib,json
from pathlib import Path
d=Path(sys.argv[1])
idx=(d/'index.bin').read_bytes()
rows=(d/'checked.rows').read_bytes()
sha=lambda b:hashlib.sha256(b).digest()
if sha(idx).hex()!='a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e' or sha(rows).hex()!='a38981cfe0e9d7cb1f1a1a1ab41db530be8db8fa6eb57850c7230f5239dd55f4':
    raise ValueError('unrecognized inputs')
image=struct.pack('<8I',3396818954,3376963559,2613986871,1704123048,697951692,2183996658,2036163741,1139574138)
def tree(l,r):
    header=image+struct.pack('<II',l,r)
    if l==r:
        h,n,b=struct.unpack_from('<II32s',idx,(l-1)*40)
        j,p,q,m,k=struct.unpack_from('<I32s32sHH',rows,(l-1)*72)
        if h!=l or j!=l:raise ValueError(l)
        a=bin(m).count('1')
        c=bin(k).count('1')
        size,need=(4,3) if l<79125 else (12,8)
        if m>=1<<size or k>=1<<size or a<need or (c!=0 if l<4 else c<need):raise ValueError(l)
        leaf=b'HL11'+struct.pack('<IIHH',h,n,m,k)+b+p+q
        return header+p+q+struct.pack('<II',a,c)+sha(leaf)
    mid=(l+r)//2
    left,right=tree(l,mid),tree(mid+1,r)
    if left[72:104]!=right[40:72]:raise ValueError(mid)
    counts=[sum(struct.unpack_from('<I',x,i)[0] for x in (left,right)) for i in (104,108)]
    return header+left[40:72]+right[72:104]+struct.pack('<II',*counts)+sha(b'HJ11'+left+right)
root=tree(1,100000)
print(json.dumps(dict(status='expected journal only',image_id_le=image.hex(),first=1,last=100000,
    legacy_precommits=struct.unpack_from('<I',root,104)[0],paired_votes=struct.unpack_from('<I',root,108)[0],
    tree_root=root[112:].hex(),journal=root.hex(),receipt_max_bytes=5000000),indent=2))

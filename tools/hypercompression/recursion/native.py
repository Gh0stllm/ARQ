"""Rebuild the private witness exclusively from original local commits and native verification."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import struct
import sys
import subprocess
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
import ahp
import local_votes

FIRST,LAST = 95515,105114
AUDIT = bytes.fromhex('29e346252b710ad236870e4b0658485b254cc87d018a7a21c4da604e9b90fef0dd6e42bfbbccec0286c2bde9697d9658c03d09b369122c13522da11ae32c7050')


def prepare(view,verifier,keys):
    def verify(h):
        _,n,parent,root,digest = local_votes.validate(view,h,verifier,keys,0)
        a = ahp.source(view,None,h,ahp.Counter())
        ahp.check(hashlib.sha512(a).digest()==digest,'commit changed')
        p,count,_ = ahp.layout(a,h)
        mask = sum(1<<a[k+202] for k in range(p,len(a),ahp.VOTE))
        ahp.check(n==count and n==bin(mask).count('1') and mask<4096)
        row = struct.pack('<II',h,mask)+parent+root+hashlib.sha256(a).digest()+bytes(24)
        return h,n,row,digest

    stream = hashlib.sha512(b'ARQ-AHP2-AUDIT')
    rows = bytearray()
    total = 0
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=2) as workers:
        for lo in range(FIRST,LAST+1,200):
            for h,n,row,digest in workers.map(verify,range(lo,min(lo+200,LAST+1))):
                ahp.check(not rows or rows[-88:-56]==row[8:40],'broken parent')
                rows.extend(row)
                stream.update(struct.pack('<Q',h)+digest)
                total += n
            if (h-FIRST+1)%2000==0:
                print('Native verification through',h,flush=True)
    ahp.check(stream.digest()==AUDIT and total==77986,'wrong archive or vote count')
    print(json.dumps(dict(rows=len(rows)//128,paired_votes=total,sha256=hashlib.sha256(rows).hexdigest(),
                          seconds=round(time.monotonic()-started,2))),flush=True)
    return rows


if __name__=='__main__':
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument('view',type=Path)
    p.add_argument('verifier',type=Path)
    p.add_argument('keys',type=Path)
    p.add_argument('receipt',type=Path)
    p.add_argument('--mode',choices=('prove','verify','execute'),default='verify')
    args = p.parse_args()
    raw = prepare(args.view,args.verifier.resolve(),args.keys.resolve())
    subprocess.run([HERE/'target/release/arq-window-stark',args.mode,args.receipt],
                   input=raw,check=True)

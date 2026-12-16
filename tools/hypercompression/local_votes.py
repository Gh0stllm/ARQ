"""Verify a local successor-epoch sample only. No endpoints, signing or wallet."""
from pathlib import Path
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import hashlib
import struct
import time

import ahp
import bundle2
import tree2


def validate(view, h, verifier, keys, wait):
    deadline = time.monotonic()+wait
    while not (view/'archives'/f'{h}.commit').exists() and time.monotonic()<deadline:
        time.sleep(2)
    a = ahp.source(view,None,h,ahp.Counter())
    p,n,_ = ahp.layout(a,h)
    bundle2.verify_votes(h,a,verifier,None,keys)
    row = json.loads((view/'blocks'/f'{h}.json').read_bytes())
    msg = a[p+17:p+202]
    seats = sorted(a[pos+202] for pos in range(p,len(a),ahp.VOTE))
    ahp.check(row['chain']==tree2.CHAIN.hex() and sorted(row['seats'])==seats)
    ahp.check(row['root']==msg[144:176].hex())
    ahp.check(msg[176:185]==struct.pack('<QB',int(row['fee']),int(row['success'])))
    return h,n,msg[80:112],msg[144:176],hashlib.sha512(a).digest()


def main():
    p = argparse.ArgumentParser()
    p.add_argument('view',type=Path)
    p.add_argument('first',type=int)
    p.add_argument('last',type=int)
    p.add_argument('verifier',type=Path)
    p.add_argument('keys',type=Path)
    p.add_argument('--wait',type=int,default=0)
    a = p.parse_args()
    ahp.check(79125<=a.first<=a.last)
    stream = hashlib.sha512(b'ARQ-AHP2-AUDIT')
    n = 0
    prev = None
    with ThreadPoolExecutor(max_workers=2) as executor:
        for start in range(a.first,a.last+1,100):
            for h,v,parent,root,digest in executor.map(
                    lambda h: validate(a.view,h,a.verifier,a.keys,a.wait),
                    range(start,min(a.last+1,start+100))):
                ahp.check(prev is None or parent==prev,'parent mismatch')
                if prev is None:
                    initial = parent
                prev = root
                stream.update(struct.pack('<Q',h)+digest)
                n += v
            print(h,n,flush=True)
    print(json.dumps(dict(first=a.first,last=a.last,paired_votes=n,
                          parent=initial.hex(),tip=prev.hex(),audit=stream.hexdigest())))


if __name__=='__main__':
    main()

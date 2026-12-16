"""Offline ARQ archive verification. Only invokes the public vote verifier."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

import ahp

CHAIN = bytes.fromhex('72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f')
OLD = bytes.fromhex('f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a')
NEW = bytes.fromhex('8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6')
change = 79125


def verify(view, early, h):
    a = ahp.source(view, early, h, ahp.Counter())
    p, n, body = ahp.layout(a, h)
    digest = hashlib.sha512(a).digest()
    if h < 4:
        ahp.check(n == 0)
        return digest, 0, 'legacy'
    old = h < change
    row = json.loads((view/'blocks'/f'{h}.json').read_bytes())
    parent = json.loads((view/'blocks'/f'{h-1}.json').read_bytes())
    votes = sorted((a[k:k+ahp.VOTE] for k in range(p,len(a),ahp.VOTE)), key=lambda v:v[202])
    seats = [v[202] for v in votes]
    expected = (CHAIN + (OLD if old else NEW) + a[19:35] + bytes.fromhex(parent['root']) +
                hashlib.sha3_256(a[39:39+body]).digest() + bytes.fromhex(row['root']) +
                struct.pack('<QB',int(row['fee']),int(row['success'])))
    if not ((3 <= n <= 4 if old else 8 <= n <= 12) and len(set(seats)) == n
            and max(seats) < (4 if old else 12)):
        return digest, n, 'quorum'
    # Always check the actual signed message, even on a projection mismatch.
    msg = votes[0][17:202]
    if not all(v[:202] == b'ARQ_CAT5_BLOCK_V1'+msg for v in votes):
        return digest, n, 'mixed statements'
    cmd = (['mainnet','/opt/arq-cat5/public'] if old else
           ['successor','/opt/arq-cat5/successor-category.bin',str(n)])
    ret = subprocess.run(['/opt/arq-qwen/ops/qwen/ai-certificate', *cmd],
                         input=msg+b''.join(votes), stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, timeout=10)
    if ret.returncode:
        return digest, n, 'verifier rejected'
    if msg != expected or sorted(row['seats']) != seats or row['chain'] != CHAIN.hex():
        return digest, n, 'projection mismatch'
    return digest, n, 'ok'


def main():
    p = argparse.ArgumentParser()
    p.add_argument('view',type=Path)
    p.add_argument('--early',type=Path,required=True)
    p.add_argument('--start',type=int,default=1)
    p.add_argument('--end',type=int,required=True)
    p.add_argument('--threads',type=int,choices=[1,2,3],default=1)
    args = p.parse_args()
    t = last = time.monotonic()
    votes = 0
    counts = ahp.Counter()
    errors = []
    stream = hashlib.sha512(b'ARQ-AHP2-AUDIT')
    with ThreadPoolExecutor(max_workers=args.threads) as workers:
        for start in range(args.start,args.end+1,64):
            ahp.guardrails(args.view)
            results = workers.map(lambda h:verify(args.view,args.early,h),
                                  range(start,min(start+64,args.end+1)))
            for h,(digest,n,status) in enumerate(results,start):
                counts[status] += 1
                stream.update(struct.pack('<Q',h)+digest)
                if status == 'ok':
                    votes += n
                elif status != 'legacy' and len(errors)<12:
                    errors.append((h,status))
            if time.monotonic()-last > 55 or start==args.start:
                last = time.monotonic()
                print(h,round(last-t,2),dict(counts),errors[:2],flush=True)
    print(json.dumps(dict(first=args.start,last=args.end,counts=counts,errors=errors,
          paired_votes=votes,seconds=round(time.monotonic()-t,3),audit=stream.hexdigest())))
    if errors:
        raise SystemExit(1)


if __name__ == '__main__':
    main()

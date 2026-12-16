"""AHP2 offline benchmark with optional archive export."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import resource
import struct
import time
from contextlib import nullcontext

import ahp
import codec2
import tree2


def restore(path,dest):
    decoder = codec2.Decode()
    with path.open('rb') as f:
        magic,h,end = ahp.HEADER.unpack(ahp.take(f,ahp.HEADER.size))
        ahp.check(magic==codec2.MAGIC and h==1 and end>=1)
        dest.mkdir(mode=0o700)
        while h<=end:
            for height,raw in decoder.frame(f,h,end-h+1):
                with (dest/f'{height}.commit').open('xb') as out:
                    out.write(raw)
                h += 1
        ahp.check(not f.read(1))


def run(view,early,end,out=None,guard=False,export=False):
    ahp.check(end>=1)
    start = last = time.monotonic()
    stats = ahp.Counter()
    enc,dec = codec2.Encode(),codec2.Decode()
    header = ahp.HEADER.pack(codec2.MAGIC,1,end)
    packed = hashlib.sha512(header)
    audit = hashlib.sha512(b'ARQ-AHP2-AUDIT')
    leaves = []
    if out:
        out.write(header)
    stats['packed'] = len(header)
    for batch in ahp.groups(view,early,1,end,stats,guard):
        frame = enc.frame(batch,stats)
        restored = dec.frame(io.BytesIO(frame),batch[0][0],len(batch))
        ahp.check(restored==batch)
        for h,a in restored:
            audit.update(struct.pack('<Q',h)+hashlib.sha512(a).digest())
            leaves.append(tree2.leaf(h,a))
        stats['packed'] += len(frame)
        packed.update(frame)
        if out:
            out.write(frame)
        if time.monotonic()-last>=45 or batch[0][0]==1:
            last = time.monotonic()
            print(h,round(last-start,2),stats['packed'],flush=True)
    ahp.check(len(leaves)==end)
    root,index,levels = tree2.build(leaves)
    ahp.check(tree2.read_index(index)==root)
    for h,digest in enumerate(leaves,1):
        if guard and h%8192==0:
            ahp.guardrails(view)
        proof = tree2.opening(levels,h)
        tree2.verify_digest(root,end,h,digest,proof)
    if export:
        print('INDEX',base64.b64encode(index).decode())
        for h in sorted({4,79124,79125,100000,end}):
            if h<=end:
                print('PROOF',h,tree2.opening(levels,h).hex())
    report = dict(stats,first=1,last=end,openings=end,root=root.hex(),
                  index_bytes=len(index),proof_bytes=len(proof),audit=audit.hexdigest(),
                  packed_sha512=packed.hexdigest(),seconds=round(time.monotonic()-start,3),
                  peak_rss=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    print(json.dumps(report),flush=True)
    return report


if __name__=='__main__':
    p = argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('--early',type=Path)
    p.add_argument('--end',type=int)
    p.add_argument('--guard',action='store_true')
    p.add_argument('--export',action='store_true')
    p.add_argument('--save',type=Path)
    p.add_argument('--restore',type=Path)
    a = p.parse_args()
    if a.restore:
        restore(a.source,a.restore)
    else:
        with (a.save.open('xb') if a.save else nullcontext()) as out:
            run(a.source,a.early,a.end or json.loads((a.source/'head.json').read_bytes())['height'],
                out,a.guard,a.export)

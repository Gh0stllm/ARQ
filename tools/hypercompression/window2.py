"""Mac/offline AHP2 comparison on a contiguous range, without a node."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import struct
import time
import ahp
import codec2
import hints2
import tree2
import bitcoin_cost

Q = struct.Struct('<QQ')


def archive(path):
    with path.open('rb') as f:
        magic,first,last = ahp.HEADER.unpack(ahp.take(f,ahp.HEADER.size))
        ahp.check(magic in (hints2.MAGIC,codec2.MAGIC,ahp.MAGIC) and 1<=first<=last)
        if magic==ahp.MAGIC:
            table = []
            decode = lambda h,r:ahp.decode(f,table,h,r)
        else:
            decoder = (hints2 if magic==hints2.MAGIC else codec2).Decode()
            decode = lambda h,r:decoder.frame(f,h,r)
        h = first
        while h<=last:
            for height,raw in decode(h,last-h+1):
                yield height,raw
                h += 1
        ahp.check(not f.read(1))


def digest_range(pairs,dest=None):
    stream = hashlib.sha512(b'ARQ-AHP2-AUDIT')
    if dest:
        dest.mkdir(mode=0o700)
    for h,a in pairs:
        stream.update(struct.pack('<Q',h)+hashlib.sha512(a).digest())
        if dest:
            with (dest/f'{h}.commit').open('xb') as out:
                out.write(a)
    return stream.hexdigest()


def window(view,first,last,out):
    ahp.check(1<=first<=last)
    out.mkdir(mode=0o700)
    stats = ahp.Counter()
    leaves = []
    audit = hashlib.sha512(b'ARQ-AHP2-AUDIT')
    begin = time.monotonic()
    def collect():
        for batch in ahp.groups(view,None,first,last,stats,False):
            for h,a in batch:
                leaves.append(tree2.leaf(h,a))
                audit.update(struct.pack('<Q',h)+hashlib.sha512(a).digest())
            yield batch
    for name,module in [('ahp1',ahp),('ahp2',codec2),('ahp2h',hints2)]:
        start = time.monotonic()
        seen = ahp.Counter()
        enc,dec = ({},[]) if module==ahp else (module.Encode(),module.Decode())
        header = ahp.HEADER.pack(module.MAGIC,first,last)
        stream = hashlib.sha512(header)
        matches = 0
        size = len(header)
        archive_path = out/(name+'.bin')
        with archive_path.open('xb') as f:
            f.write(header)
            batches = collect() if module==ahp else ahp.groups(view,None,first,last,ahp.Counter(),False)
            check_digest = hashlib.sha512(b'ARQ-AHP2-AUDIT')
            for batch in batches:
                h = batch[0][0]
                if module==ahp:
                    frame = ahp.encode(batch,enc,seen)
                    original = ahp.decode(io.BytesIO(frame),dec,h,len(batch))
                else:
                    frame = enc.frame(batch,seen)
                    original = dec.frame(io.BytesIO(frame),h,len(batch))
                ahp.check(original==batch)
                for height,a in original:
                    check_digest.update(struct.pack('<Q',height)+hashlib.sha512(a).digest())
                matches += len(batch)
                stream.update(frame)
                size += len(frame)
                f.write(frame)
        ahp.check(matches==last-first+1 and size==archive_path.stat().st_size)
        ahp.check(check_digest.digest()==audit.digest())
        stats[name] = dict(seen,size=size,sha512=stream.hexdigest(),
                           seconds=round(time.monotonic()-start,3),matches=matches)
        print(name,size,matches,flush=True)
        del enc,dec
    n = len(leaves)
    inner,index,levels = tree2.build(leaves)
    ahp.check(tree2.read_index(index)==inner)
    bounds = Q.pack(first,last)
    root = tree2.H(b'W'+bounds+inner)
    for pos,leaf in enumerate(leaves,1):
        path = tree2.opening(levels,pos)
        tree2.verify_digest(inner,n,pos,leaf,path)
        if pos in (1,n//2,n):
            (out/f'{first+pos-1}.proof').write_bytes(path)
    (out/'window.index').write_bytes(bounds+index)
    report = dict(stats,first=first,last=last,openings=n,proof_bytes=len(path),
                  index_bytes=len(bounds)+len(index),root=root.hex(),
                  audit=audit.hexdigest(),seconds=round(time.monotonic()-begin,2))
    best = min(('ahp1','ahp2','ahp2h'),key=lambda x:report[x]['size'])
    report['best'] = best
    report['fees'] = {k:bitcoin_cost.quote(size) for k,size in (
        ('raw',report['ahp1']['raw_bytes']),('best',report[best]['size']),
        ('index',report['index_bytes']))}
    ahp.check(digest_range(archive(out/(best+'.bin')))==audit.hexdigest())
    (out/'result.json').write_text(json.dumps(report,indent=2)+'\n')
    return report


def opening(index,expected,h,a,path):
    first,last = Q.unpack_from(index)
    inner = tree2.read_index(index[Q.size:])
    ahp.check(tree2.H(b'W'+index[:Q.size]+inner)==expected)
    ahp.check(tree2.HEADER.unpack_from(index,Q.size)[2]==last-first+1)
    ahp.check(first<=h<=last and int.from_bytes(a[19:27],'little')==h)
    tree2.verify_digest(inner,last-first+1,h-first+1,tree2.leaf(h,a),path)


if __name__=='__main__':
    p = argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--first',type=int)
    p.add_argument('--last',type=int)
    p.add_argument('--restore',action='store_true')
    a = p.parse_args()
    if a.restore:
        print(digest_range(archive(a.source),a.out))
    else:
        window(a.source,a.first,a.last,a.out)

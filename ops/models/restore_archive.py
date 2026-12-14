"""Reconstruct exact GGUF bytes from public certified archive records on a mirror."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

sys.path[:0]=['/opt/arq-public','/opt/arq-q20']
from model_archive import decode, IMAGES, WIDTH
from restore import verify, read


def check(name, index, prior):
    step = read(f'inference/{name}-part-{index}.json')
    h = step['height']
    if not prior < h <= read('head.json')['height']:
        raise ValueError('invalid archive height')
    block, raw = verify(h)
    _, info = decode(raw,h)
    tx = hashlib.sha3_256(raw).hexdigest()
    if (block['body_id']!=tx or block['model_archive']!=info or info['name']!=name or
        info['part']!=index or info['parent']!=read(f'blocks/{h-1}.json')['root'] or
        dict(info, height=h, body_id=tx, root=block['root'])!=step):
        raise ValueError('invalid archive index or body')
    return h, memoryview(raw)[91:91+info['size']]


def restore(name, dest=None):
    _, size, sha, _ = next(x for x in IMAGES if x[0]==name)
    parts = (size+WIDTH-1)//WIDTH
    digest = hashlib.sha256()
    count = last = 0
    output = dest.open('xb') if dest else None
    try:
        for i in range(parts):
            last, data = check(name,i,last)
            if i==0: first=last
            count += len(data)
            digest.update(data)
            if output: output.write(data)
        if count!=size or digest.hexdigest()!=sha:
            raise ValueError('wrong final image')
        return dict(name=name,bytes=count,sha256=sha,first=first,last=last,parts=parts)
    except BaseException:
        if output: dest.unlink(missing_ok=True)
        raise
    finally:
        if output: output.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('model',choices=['gemma','phi'])
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    print(json.dumps(restore(args.model,args.output)))

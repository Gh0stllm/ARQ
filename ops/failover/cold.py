"""Lossless offline V2 certificate packing. Never removes or replaces input archives."""
import argparse
import hashlib
import json
import math
import subprocess
from pathlib import Path

# Four rows of a systematic (4,2) Reed-Solomon generator over GF(256).
# a, b, a+b, a+2b are pairwise linearly independent.
ROWS = ((1,0),(0,1),(1,1),(1,2))
MAX_BLOCK = 240000
MAX_COUNT = 64
MAGIC = b'ARQ_LOCAL_COMMIT_V2'
FORMAT = 'ARQ-COLD-V1'

def digest(b):
    return hashlib.sha3_512(b).hexdigest()

def gf(a,b):
    out = 0
    while b:
        if b & 1:
            out ^= a
        a = (a<<1) ^ (0x11d if a&128 else 0)
        b >>= 1
    return out

def scale(data, factor):
    if factor == 1:
        return data
    if factor == 0:
        return bytes(len(data))
    return data.translate(bytes(gf(x,factor) for x in range(256)))

def xor(a,b):
    if len(a)!=len(b):
        raise ValueError('width mismatch')
    return (int.from_bytes(a,'little')^int.from_bytes(b,'little')).to_bytes(len(a),'little')

def shards(payload):
    width = (len(payload)+1)//2
    a,b = payload[:width],payload[width:].ljust(width,b'\0')
    return [a,b,xor(a,b),xor(a,scale(b,2))]

def decode(i,x,j,y):
    if i==j or not (0<=i<4 and 0<=j<4):
        raise ValueError('need two different seats')
    a,b = ROWS[i]
    c,d = ROWS[j]
    det = gf(a,d)^gf(b,c)
    inv = next(k for k in range(1,256) if gf(det,k)==1)
    return (xor(scale(x,gf(d,inv)),scale(y,gf(b,inv)))+
            xor(scale(x,gf(c,inv)),scale(y,gf(a,inv))))

def validate(h,raw):
    if not 39<=len(raw)<=MAX_BLOCK or not raw.startswith(MAGIC):
        raise ValueError('unsupported certificate format')
    if int.from_bytes(raw[19:27],'little')!=h:
        raise ValueError('nonsequential height')

def record(obj):
    return json.dumps(obj,sort_keys=True,separators=(',',':')).encode()

def pack(first, blocks, level=9):
    if not 1<=len(blocks)<=MAX_COUNT or first<4:
        raise ValueError('bad segment range')
    for h,b in enumerate(blocks,first):
        validate(h,b)
    raw = b''.join(blocks)
    trial = subprocess.run(['zstd','-q','-T1',f'-{level}','-c'],input=raw,
                            capture_output=True,check=True,timeout=90).stdout
    codec,payload = ('zstd',trial) if len(trial)<len(raw) else ('raw',raw)
    parts = shards(payload)
    manifest = record(dict(format=FORMAT,first=first,sizes=list(map(len,blocks)),
                           codec=codec,length=len(payload),raw=digest(raw),
                           hashes=list(map(digest,parts))))
    return manifest,parts

def restore(manifest, trusted, available):
    # The manifest digest must come from independent trusted storage.
    if len(manifest)>16384 or digest(manifest)!=trusted:
        raise ValueError('untrusted manifest')
    m=json.loads(manifest)
    sizes=m['sizes']
    if (m['format']!=FORMAT or not 1<=len(sizes)<=MAX_COUNT or m['first']<4
        or any(type(n)!=int or not 39<=n<=MAX_BLOCK for n in sizes)
        or len(m['hashes'])!=4 or not 0<m['length']<=sum(sizes)):
        raise ValueError('bad manifest')
    width=math.ceil(m['length']/2)
    good=[(i,p) for i,p in available.items() if i in range(4) and len(p)==width
          and digest(p)==m['hashes'][i]]
    if len(good)<2:
        raise ValueError('fewer than two intact distinct shares')
    payload=decode(*good[0],*good[1])[:m['length']]
    if m['codec']=='zstd':
        raw=subprocess.run(['zstd','-q','-dc','-M32MB'],input=payload,
                           capture_output=True,check=True,timeout=30).stdout
    elif m['codec']=='raw':
        raw=payload
    else:
        raise ValueError('unknown codec')
    if len(raw)!=sum(sizes) or digest(raw)!=m['raw']:
        raise ValueError('reconstructed bytes differ')
    offset=0
    blocks={}
    for h,size in enumerate(sizes,m['first']):
        blocks[h]=raw[offset:offset+size]
        validate(h,blocks[h])
        offset+=size
    return blocks

def read_file(p,limit):
    with p.open('rb') as f:
        data=f.read(limit+1)
    if len(data)>limit:
        raise ValueError('oversized input')
    return data

def save_new(p,data):
    with p.open('xb') as f:
        f.write(data)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    commands=parser.add_subparsers(dest='action',required=True)
    enc=commands.add_parser('pack')
    enc.add_argument('first',type=int)
    enc.add_argument('count',type=int,choices=range(1,MAX_COUNT+1))
    dec=commands.add_parser('restore')
    dec.add_argument('trusted_digest')
    for sub in (enc,dec):
        sub.add_argument('src',type=Path)
        sub.add_argument('out',type=Path)
    a=parser.parse_args()
    if a.action=='pack':
        raw=[read_file(a.src/f'{h}.commit',MAX_BLOCK) for h in range(a.first,a.first+a.count)]
        m,parts=pack(a.first,raw)
        a.out.mkdir(mode=0o700)
        for i,part in enumerate(parts):
            save_new(a.out/f'{i}.shard',part)
        save_new(a.out/'manifest.json',m)
        print(digest(m))
    else:
        m=read_file(a.src/'manifest.json',16384)
        parts={}
        for i in range(4):
            path=a.src/f'{i}.shard'
            if path.is_file() and path.stat().st_size<=MAX_BLOCK*MAX_COUNT//2:
                parts[i]=read_file(path,MAX_BLOCK*MAX_COUNT//2)
        blocks=restore(m,a.trusted_digest,parts)
        a.out.mkdir(mode=0o700)
        for h,b in blocks.items():
            save_new(a.out/f'{h}.commit',b)

if __name__=='__main__':
    main()

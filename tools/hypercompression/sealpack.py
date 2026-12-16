"""AHP3 receipt codec. Does not parse, trust, or verify the underlying STARK."""
import argparse
from collections import Counter
from hashlib import sha512
from pathlib import Path
import struct

P=2013265921
MAGIC=b'ARQSEAL3'
HEAD=struct.Struct('<8sII64s')
MAX=2_000_000
CHUNK=160


def check(ok):
    if not ok:
        raise ValueError('invalid seal pack')


def width(n):
    return ((P**n-1).bit_length()+7)//8


def encode(b):
    check(0<len(b)<=MAX)
    count=len(b)//4
    words=struct.unpack_from(f'<{count}I',b)
    stats=Counter()
    seen={}
    control=bytearray()
    numbers=[]
    i=gap=0
    while i<count:
        prev=seen.get(words[i:i+3]) if i+3<=count else None
        if prev is not None:
            n=3
            while n<65535 and i+n<count and words[i+n]==words[prev+n]:
                n+=1
            stats['copied_words']+=n
            control.extend(struct.pack('<IHI',gap,n,i-prev))
        elif words[i]>=P:
            control.extend(struct.pack('<IHI',gap,0,words[i]))
            stats['exceptions']+=1
            n=1
        else:
            numbers.append(words[i])
            if i+3<=count:
                seen[words[i:i+3]]=i
            gap+=1
            i+=1
            continue
        for k in range(i,min(count-2,i+n)):
            seen[words[k:k+3]]=k
        i+=n
        gap=0
    out=bytearray(HEAD.pack(MAGIC,len(b),len(control),sha512(b).digest()))
    out.extend(control)
    for i in range(0,len(numbers),CHUNK):
        chunk=numbers[i:i+CHUNK]
        acc=0
        for word in reversed(chunk):
            acc=acc*P+word
        out.extend(acc.to_bytes(width(len(chunk)),'little'))
    out.extend(b[count*4:])
    # Raw fallback bounds worst-case inflation to header size.
    if len(out)>HEAD.size+len(b):
        return HEAD.pack(MAGIC,len(b),0xffffffff,sha512(b).digest())+b,stats
    return bytes(out),stats


def decode(data):
    check(HEAD.size<len(data)<=MAX+HEAD.size)
    tag,size,length,digest=HEAD.unpack_from(data)
    check(tag==MAGIC and 0<size<=MAX)
    if length==0xffffffff:
        b=data[HEAD.size:]
    else:
        check(length%10==0 and HEAD.size+length<=len(data))
        controls=list(struct.iter_unpack('<IHI',data[HEAD.size:HEAD.size+length]))
        total=size//4
        k=total-sum(n or 1 for _,n,_ in controls)
        check(k>=0)
        numbers=[]
        p=HEAD.size+length
        for i in range(0,k,CHUNK):
            n=min(CHUNK,k-i)
            w=width(n)
            check(p+w<=len(data))
            acc=int.from_bytes(data[p:p+w],'little')
            for _ in range(n):
                acc,v=divmod(acc,P)
                numbers.append(v)
            check(acc==0)
            p+=w
        check(len(data)-p==size%4)
        words=[]
        off=0
        for gap,n,x in controls:
            check(off+gap<=k)
            words.extend(numbers[off:off+gap])
            off+=gap
            if n:
                check(n>=3 and 0<x<=len(words))
                for _ in range(n):
                    words.append(words[-x])
            else:
                check(x>=P)
                words.append(x)
        words.extend(numbers[off:])
        check(len(words)==total)
        b=struct.pack(f'<{total}I',*words)+data[p:]
    check(len(b)==size and sha512(b).digest()==digest)
    return b


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source',type=Path)
    p.add_argument('dest',type=Path)
    p.add_argument('--decode',action='store_true')
    a=p.parse_args()
    check(a.source.stat().st_size<=MAX+HEAD.size)
    raw=a.source.read_bytes()
    if a.decode:
        out=decode(raw)
    else:
        out,stats=encode(raw)
        check(decode(out)==raw)
        print(dict(stats))
    with a.dest.open('xb') as f:
        f.write(out)
    print(len(raw),len(out),sha512(out).hexdigest())

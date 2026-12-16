from pathlib import Path
import struct,hashlib,sys
root,out=map(Path,sys.argv[1:])
index=(root/'index.bin').read_bytes()
if hashlib.sha256(index).hexdigest()!='a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e':raise ValueError('index')
for first in (1,79001,99501):
    with (root/str(first)).open('rb') as f:
        for h in range(first,first+500):
            height,skip,n=struct.unpack('<III',f.read(12))
            if h!=height or skip>4000000 or n>37000000:raise ValueError(h)
            f.seek(skip,1)
            if h not in (1,2,3,4,5,6,7,8,100,79124,79125,99997,99998,99999,100000):
                f.seek(n,1)
                continue
            b=f.read(n)
            if struct.pack('<II32s',h,len(b),hashlib.sha256(b).digest())!=index[40*h-40:40*h]:raise ValueError(h)
            (out/f'{h}.commit').write_bytes(b)
            print(h,len(b))

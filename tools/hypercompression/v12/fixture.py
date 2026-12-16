"""Build the public statement from a native capture and archived public records."""
from pathlib import Path
import hashlib,sys,struct
d,t=map(Path,sys.argv[1:])
def read(path,digest):
    b=path.read_bytes()
    if hashlib.sha256(b).hexdigest()!=digest:raise ValueError(path.name)
    return b
b=read(t/'100000.commit','12c727a469cbfa32a7a454ba638861c623a762e70e5dd037df66dd0a1faf3c61')
keys=read(t/'transition.bin','9499edfdfa54eef1a2821d19fcde675c5e37093826453cf891d8465e82490f31')
layers=read(d/'sample.bin','bc424d3031c4b56ce757aea5e1452e79faecf014731768ab6004b0b0d00c63bd')
p=39+struct.unpack_from('<I',b,35)[0]
q=p+2+b[p]*3312
for i in range(8):
    vote=b[q+34622*i:q+34622*(i+1)]
    seat=vote[202]
    pk=keys[23436+seat*2656+2592:23436+(seat+1)*2656]
    endpoints=bytearray()
    for j in range(8):
        a=4385*(i*8+j)
        if layers[a]!=seat or layers[a+1:a+33]!=pk[:32]:raise ValueError('key')
        endpoints.extend(layers[a+2241:a+4385])
    data=pk+vote[:203]+vote[4830:]+endpoints
    print(i,seat,len(data),hashlib.sha256(data).hexdigest())
    (d/f'statement-{i}.bin').write_bytes(data)

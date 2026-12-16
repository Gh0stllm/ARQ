"""A deterministic partition of the authenticated v9 index. No proof claims."""
import hashlib,json,struct,sys
from pathlib import Path
PIN="a0d7a45a45c175a6ce2609162c4378e82024b909a0f60928845e12c33265fa8e"
def ranges(data):
    if len(data)!=4000000 or hashlib.sha256(data).hexdigest()!=PIN:
        raise ValueError('not the authenticated Helix Genesis index')
    out=[]
    for i in range(10):
        part=data[i*400000:(i+1)*400000]
        lo=i*10000+1;hi=lo+9999;size=0
        for h,(n,k,d) in enumerate(struct.iter_unpack('<II32s',part),lo):
            if n!=h or not 40<=k<=37000000 or not any(d):raise ValueError(h)
            size+=k
        out.append(dict(range=i+1,first=lo,last=hi,bytes=size,index_sha256=hashlib.sha256(part).hexdigest(),legacy_only=3 if i==0 else 0,paired_required=9997 if i==0 else 10000,transition=lo<=79125<=hi))
    if sum(x['bytes'] for x in out)!=25672510034:raise ValueError('byte count')
    return out
if __name__=='__main__':print(json.dumps(ranges(Path(sys.argv[1]).read_bytes()),indent=2))

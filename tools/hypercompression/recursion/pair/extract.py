"""Derive the exact guest input from an archived, checksummed ARQ block."""
import hashlib,json,struct,sys
from pathlib import Path

def extract(view,h,seat):
    row=json.loads((view/'blocks'/f'{h}.json').read_bytes())
    raw=(view/'archives'/f'{h}.commit').read_bytes()
    keys=(view/'category-public.bin').read_bytes()
    if len(keys)!=31872 or hashlib.sha256(raw).hexdigest()!=row['archive_sha256']:
        raise ValueError('bad snapshot')
    height,rnd,n=struct.unpack_from('<QQI',raw,19)
    p=39+n
    p+=1+3312*raw[p]
    if height!=h or rnd or not 8<=raw[p]<=12 or len(raw)!=p+1+raw[p]*34622:
        raise ValueError('wrong height or certificate')
    votes=[raw[i:i+34622] for i in range(p+1,len(raw),34622)]
    vote,=[v for v in votes if v[202]==seat]
    if (vote[81:97]!=raw[19:35] or hashlib.sha3_256(raw[39:39+n]).digest()!=vote[129:161]
            or vote[161:193].hex()!=row['root']):
        raise ValueError('statement mismatch')
    return keys+vote+bytes(2)

if __name__=='__main__':
    sys.stdout.buffer.write(extract(Path(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3])))

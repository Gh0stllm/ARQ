"""AHP2 evidence pack for selected heights. Requires a separately trusted root."""
import argparse
import hashlib
from pathlib import Path
import struct
import subprocess

import tree2

SAMPLES = (79124,79125,100000,105114)
MAGIC = b'ARQSHOW2'
VOTE = 34622
require = tree2.require


def build(folder):
    out = bytearray(MAGIC)
    out.extend((folder/'history.ahp2m').read_bytes())
    for h in SAMPLES:
        raw = (folder/f'{h}.commit').read_bytes()
        out.extend(struct.pack('<I',len(raw)))
        out.extend(raw)
        out.extend((folder/f'{h}.proof').read_bytes())
    return bytes(out)


def verify_votes(h,raw,verifier,old_keys,new_keys):
    require(raw[:19]==b'ARQ_LOCAL_COMMIT_V2')
    height,rnd,b = struct.unpack_from('<QQI',raw,19)
    require(height==h and 0<b<len(raw)-40)
    p = 39+b
    p += 1+raw[p]*3312
    require(p<len(raw))
    count = raw[p]
    require(p+1+count*VOTE==len(raw))
    votes = sorted([raw[i:i+VOTE] for i in range(p+1,len(raw),VOTE)],key=lambda v:v[202])
    require(count==4 if h<79125 else 8<=count<=12)
    msg = votes[0][17:202]
    require(msg[:32]==tree2.CHAIN and msg[64:80]==raw[19:35])
    require(msg[112:144]==hashlib.sha3_256(raw[39:39+b]).digest())
    require(all(v[:202]==b'ARQ_CAT5_BLOCK_V1'+msg for v in votes))
    args = ['mainnet',old_keys] if h<79125 else ['successor',new_keys,str(count)]
    subprocess.run([verifier,*args],input=msg+b''.join(votes),check=True,timeout=10)


def check(data,root,verifier=None,old_keys=None,new_keys=None):
    require(data.startswith(MAGIC))
    n = SAMPLES[-1]
    p = len(MAGIC)
    end = p+tree2.HEADER.size+((n+7)//8)*tree2.WIDTH
    index = data[p:end]
    require(tree2.read_index(index)==root and tree2.HEADER.unpack_from(index)[2]==n)
    path_length = tree2.WIDTH*(n-1).bit_length()
    for h in SAMPLES:
        require(end+4<=len(data))
        size, = struct.unpack_from('<I',data,end)
        p = end+4
        end = p+size+path_length
        require(39<=size<=37000000 and end<=len(data))
        raw = data[p:p+size]
        require(struct.unpack_from('<Q',raw,19)[0]==h)
        tree2.verify(root,n,h,raw,data[p+size:end])
        if verifier:
            require(old_keys and new_keys)
            verify_votes(h,raw,verifier,old_keys,new_keys)
    require(end==len(data))


if __name__=='__main__':
    p = argparse.ArgumentParser()
    p.add_argument('pack',type=Path)
    p.add_argument('root')
    p.add_argument('--build',type=Path)
    p.add_argument('--verifier')
    p.add_argument('--old-keys')
    p.add_argument('--new-keys')
    a = p.parse_args()
    data = build(a.build) if a.build else a.pack.read_bytes()
    check(data,bytes.fromhex(a.root),a.verifier,a.old_keys,a.new_keys)
    if a.build:
        with a.pack.open('xb') as f:
            f.write(data)
    print('Index + four inclusions OK. Vote signatures:', 'checked' if a.verifier else 'unchecked')
    print(len(data),hashlib.sha512(data).hexdigest())

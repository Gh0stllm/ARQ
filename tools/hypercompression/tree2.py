"""AHP2 authenticated index. Inclusion only. The root needs independent authentication."""
import hashlib
import struct

HEADER = struct.Struct('<8s32sQ')
CHAIN = bytes.fromhex('72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f')
MAGIC = b'ARQAHP2M'
WIDTH = 96
GROUP = 8


def require(ok):
    if not ok:
        raise ValueError('invalid AHP2 index or opening')


def H(data):
    return hashlib.shake_256(b'ARQ-AHP2-TREE'+data).digest(WIDTH)


def leaf(height, raw):
    state = hashlib.shake_256(b'ARQ-AHP2-LEAF'+CHAIN+struct.pack('<QQ',height,len(raw)))
    state.update(raw)
    return state.digest(WIDTH)


def parent(a,b):
    return H(b'N'+a+b)


def build(leaves):
    n = len(leaves)
    require(n > 0 and all(len(a)==WIDTH for a in leaves))
    size = max(GROUP,1<<(n-1).bit_length())
    empty = H(b'P')
    levels = [list(leaves)+[empty]*(size-n)]
    while len(levels[-1])>1:
        layer = levels[-1]
        levels.append([parent(layer[i],layer[i+1]) for i in range(0,len(layer),2)])
    header = HEADER.pack(MAGIC,CHAIN,n)
    index = header+b''.join(levels[3][:(n+7)//8])
    root = H(b'R'+header+levels[-1][0])
    return root,index,levels


def read_index(data):
    require(len(data)>=HEADER.size)
    magic,chain,n = HEADER.unpack_from(data)
    count = (n+7)//8
    require(magic==MAGIC and chain==CHAIN and n>0 and len(data)==HEADER.size+count*WIDTH)
    layer = [data[i:i+WIDTH] for i in range(HEADER.size,len(data),WIDTH)]
    pad = H(b'P')
    for _ in range(3):
        pad = parent(pad,pad)
    layer += [pad]*((1<<(count-1).bit_length())-count)
    while len(layer)>1:
        layer = [parent(layer[i],layer[i+1]) for i in range(0,len(layer),2)]
    return H(b'R'+data[:HEADER.size]+layer[0])


def opening(levels,height):
    i = height-1
    return b''.join(layer[(i>>k)^1] for k,layer in enumerate(levels[:-1]))


def verify_digest(root,n,h,digest,proof):
    require(1<=h<=n and len(digest)==WIDTH)
    depth = max(3,(n-1).bit_length())
    require(len(proof)==depth*WIDTH)
    i = h-1
    for j in range(0,len(proof),WIDTH):
        sibling = proof[j:j+WIDTH]
        digest = parent(sibling,digest) if i&1 else parent(digest,sibling)
        i >>= 1
    require(H(b'R'+HEADER.pack(MAGIC,CHAIN,n)+digest)==root)


def verify(root,n,h,raw,proof):
    verify_digest(root,n,h,leaf(h,raw),proof)


if __name__ == '__main__':
    import argparse
    from pathlib import Path
    p = argparse.ArgumentParser()
    p.add_argument('index',type=Path)
    p.add_argument('root',help='independently trusted 96-byte root in hex')
    p.add_argument('--height',type=int)
    p.add_argument('--commit',type=Path)
    p.add_argument('--proof',type=Path)
    args = p.parse_args()
    data = args.index.read_bytes()
    root = bytes.fromhex(args.root)
    require(read_index(data)==root)
    if any(x is not None for x in (args.height,args.commit,args.proof)):
        require(all((args.height,args.commit,args.proof)))
        verify(root,HEADER.unpack_from(data)[2],args.height,args.commit.read_bytes(),args.proof.read_bytes())
        print('Commit inclusion verified')
    print('Index matches supplied root')

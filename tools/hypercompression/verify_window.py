"""Check a window proof using an expected AHP2 window root and an original commit."""
import argparse
from pathlib import Path
import struct
import tree2


def verify(index,root,h,raw,proof):
    tree2.require(len(index)>=16)
    first,last = struct.unpack_from('<QQ',index)
    inner = tree2.read_index(index[16:])
    tree2.require(tree2.H(b'W'+index[:16]+inner)==root)
    tree2.require(tree2.HEADER.unpack_from(index,16)[2]==last-first+1)
    tree2.require(1<=first<=h<=last and raw[:19] in
                  (b'ARQ_LOCAL_COMMIT_V1',b'ARQ_LOCAL_COMMIT_V2'))
    tree2.require(int.from_bytes(raw[19:27],'little')==h)
    tree2.verify_digest(inner,last-first+1,h-first+1,tree2.leaf(h,raw),proof)


if __name__=='__main__':
    p = argparse.ArgumentParser()
    p.add_argument('root',help='Expected range root from an independent source')
    p.add_argument('index',type=Path)
    p.add_argument('height',type=int)
    p.add_argument('commit',type=Path)
    p.add_argument('proof',type=Path)
    a = p.parse_args()
    verify(a.index.read_bytes(),bytes.fromhex(a.root),a.height,a.commit.read_bytes(),
           a.proof.read_bytes())
    print('Inclusion verified at height',a.height)

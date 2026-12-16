"""Optional AHP2H codec. Encode an ML-DSA-87 hint as a ranked subset."""
from bisect import bisect_right
from functools import lru_cache
from math import comb
import codec2
from ahp import check, take, PREFIX

MAGIC = b'ARQ-AH2H'


@lru_cache(maxsize=76)
def row(k):
    return [comb(i,k) for i in range(2049)]


def width(k):
    return ((comb(2048,k)-1).bit_length()+7)//8


def pack(hints):
    check(len(hints)==83)
    last = rank = 0
    for poly,stop in enumerate(hints[75:]):
        if not last<=stop<=75:
            return b'\xff'+hints
        prev = -1
        for j in range(last,stop):
            if hints[j]<=prev:
                return b'\xff'+hints
            prev = hints[j]
            rank += row(j+1)[poly*256+prev]
        last = stop
    if any(hints[last:75]):
        return b'\xff'+hints
    return bytes([last])+rank.to_bytes(width(last),'little')


def unpack(f):
    k = take(f,1)[0]
    if k==255:
        return take(f,83)
    check(k<=75)
    rank = int.from_bytes(take(f,width(k)),'little')
    check(rank<comb(2048,k))
    out = bytearray(83)
    stop = 2048
    for i in range(k,0,-1):
        values = row(i)
        pos = bisect_right(values,rank,0,stop)-1
        check(i-1<=pos<stop)
        rank -= values[pos]
        stop = pos
        out[i-1] = pos%256
        out[75+pos//256] += 1
    for i in range(76,83):
        out[i] += out[i-1]
    return bytes(out)


class Encode(codec2.Encode):
    def vote(self,v):
        self.m.write(v[:203])
        hints = pack(bytes(v[4747:4830]))
        self.stats['hint_bytes'] += len(hints)
        self.stats['raw_hints'] += int(hints[0]==255)
        self.o.write(hints)
        self.o.write(v[203:4747])
        self.o.write(v[4830:PREFIX-96])
        self.auth(v[PREFIX-96:PREFIX])
        for off in (PREFIX,PREFIX+2400):
            part = v[off:off+2400]
            if not self.ref(part,self.layers,codec2.LAYERS,'layer_hits'):
                self.o.write(part[:2144])
                self.auth(part[2144:])


class Decode(codec2.Decode):
    def vote(self,out):
        out.write(take(self.m,203))
        hints = unpack(self.o)
        out.write(take(self.o,4544))
        out.write(hints)
        out.write(take(self.o,PREFIX-96-4830))
        out.write(self.auth(3))
        for _ in range(2):
            part = self.ref(self.layers)
            if part is None:
                part = take(self.o,2144)+self.auth(8)
                if len(self.layers)<codec2.LAYERS:
                    self.layers.append(part)
            out.write(part)

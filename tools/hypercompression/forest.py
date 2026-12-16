"""AHP3: implicit hypertree coordinates for the fixed ARQ successor archive."""
import hashlib
import io
import struct

import ahp
import hints2
import codec2

MAGIC = b'ARQ-AHP3'
DOMAIN = b'ARQ_CAT5_BLOCK_V1'
START = ahp.VOTE - 3 * 2400
MAX_BLOCKS = 9600


def keys(roster):
    ahp.check(len(roster)==12*2656)
    return b''.join(roster[i+2592:i+2656] for i in range(0,len(roster),2656))


class Forest:
    """Implicit order is shared by both ends. Never accept a wrong prediction."""
    def __init__(self, public):
        ahp.check(len(public)==12*64)
        self.public=public
        self.parts={}
        self.nodes={}

    def walk(self,msg,r,exchange):
        seat=msg[202]
        ahp.check(msg[:17]==DOMAIN and seat<12)
        pk=self.public[seat*64:seat*64+64]
        # SHAKE-256s uses 39 FORS bytes, seven tree bytes, one leaf byte.
        prefix=hashlib.shake_256(r+pk+b'\x00\x11'+DOMAIN+msg).digest(47)[39:42]
        for layer in (5,6,7):
            tree=int.from_bytes(prefix[:7-layer],'big')
            leaf=prefix[7-layer]
            group=(seat,layer,tree)
            pos=group+(leaf,)
            wots=exchange(self.parts.get(pos),2144,'wots')
            self.parts[pos]=wots
            for depth in range(8):
                sibling=(leaf>>depth)^1
                address=group+(depth,sibling)
                val=self.nodes.get(address)
                label='reuse'
                if val is None and depth:
                    left=self.nodes.get(group+(depth-1,2*sibling))
                    right=self.nodes.get(group+(depth-1,2*sibling+1))
                    if left is not None and right is not None:
                        adrs=struct.pack('>IIQIIII',layer,0,tree,2,0,depth,sibling)
                        val=hashlib.shake_256(pk[:32]+adrs+left+right).digest(32)
                        label='derived'
                self.nodes[address]=exchange(val,32,label)


class Encoder(codec2.Encode):
    def __init__(self,public):
        self.forest=Forest(public)

    def vote(self,v):
        msg=bytes(v[:203])
        self.m.write(msg)
        self.o.write(hints2.pack(bytes(v[4747:4830])))
        self.o.write(v[203:4747])
        self.o.write(v[4830:START])
        offset=START
        def exchange(predicted,length,label):
            nonlocal offset
            actual=bytes(v[offset:offset+length])
            offset+=length
            if predicted is None:
                self.o.write(actual)
            else:
                ahp.check(predicted==actual,'conflicting or noncanonical subtree')
                self.stats[label]+=1
            return actual
        self.forest.walk(msg,bytes(v[4830:4862]),exchange)
        ahp.check(offset==len(v))


class Decoder(codec2.Decode):
    def __init__(self,public):
        self.forest=Forest(public)

    def vote(self,out):
        msg=ahp.take(self.m,203)
        out.write(msg)
        hints=hints2.unpack(self.o)
        out.write(ahp.take(self.o,4544))
        out.write(hints)
        lead=ahp.take(self.o,START-4830)
        out.write(lead)
        def exchange(predicted,length,label):
            value=ahp.take(self.o,length) if predicted is None else predicted
            out.write(value)
            return value
        self.forest.walk(msg,lead[:32],exchange)


def read(f):
    magic,first,end=ahp.HEADER.unpack(ahp.take(f,ahp.HEADER.size))
    ahp.check(magic==MAGIC and 79125<=first<=end<first+MAX_BLOCKS)
    dec=Decoder(ahp.take(f,768))
    h=first
    while h<=end:
        for item in dec.frame(f,h,end-h+1):
            yield item
            h+=1
    ahp.check(not f.read(1),'trailing data')


def pack(view,first,end,out):
    ahp.check(79125<=first<=end<first+MAX_BLOCKS)
    public=keys((view/'category-public.bin').read_bytes())
    header=ahp.HEADER.pack(MAGIC,first,end)+public
    enc,dec=Encoder(public),Decoder(public)
    stats=ahp.Counter()
    stats['bytes']=len(header)
    out.write(header)
    for batch in ahp.groups(view,None,first,end,stats,False):
        frame=enc.frame(batch,stats)
        ahp.check(batch==dec.frame(io.BytesIO(frame),batch[0][0],len(batch)))
        stats['compared']+=len(batch)
        stats['bytes']+=len(frame)
        out.write(frame)
    return stats

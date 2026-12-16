"""AHP2 commit codec. All dictionary entries come from the stream itself."""
import hashlib
import io
import struct

from ahp import HEADER, U, VOTE, PREFIX, LIMIT, layout, check, take, zstd

MAGIC = b'ARQ-AHP2'
FRAME = struct.Struct('<IIII64s')
LAYERS = 410000
NODES = 1400000


class Encode:
    def __init__(self):
        self.layers = {}
        self.nodes = {}

    def ref(self, obj, table, limit, count):
        key = bytes(obj)
        index = table.get(key,0)
        if not index and len(table)<limit:
            table[key] = len(table)+1
        self.m.write(U.pack(index))
        if index:
            self.stats[count] += 1
        return index

    def auth(self, path):
        for off in range(0,len(path),32):
            node = path[off:off+32]
            if not self.ref(node,self.nodes,NODES,'auth_hits'):
                self.o.write(node)

    def vote(self,v):
        self.m.write(v[:203])
        # Isolate ML-DSA-87 hint encodings from the rest of the signature.
        self.m.write(v[4747:4830])
        self.o.write(v[203:4747])
        self.o.write(v[4830:PREFIX-96])
        self.auth(v[PREFIX-96:PREFIX])
        for off in (PREFIX,PREFIX+2400):
            part = v[off:off+2400]
            if not self.ref(part,self.layers,LAYERS,'layer_hits'):
                self.o.write(part[:2144])
                self.auth(part[2144:])

    def frame(self,batch,stats):
        self.stats = stats
        self.m,self.o = io.BytesIO(),io.BytesIO()
        checksum = hashlib.sha512()
        for h,a in batch:
            p,n,body = layout(a,h)
            stats['raw'] += len(a)
            stats['body'] += body
            stats['votes'] += n
            checksum.update(U.pack(len(a)))
            checksum.update(a)
            self.m.write(struct.pack('<IB',p,n))
            self.m.write(a[:p])
            for i in range(n):
                self.vote(memoryview(a)[p+i*VOTE:p+(i+1)*VOTE])
        meta = self.m.getvalue()
        opaque = self.o.getvalue()
        packed = zstd(meta,7 if len(meta)<3000000 else 3)
        return FRAME.pack(len(batch),len(meta),len(packed),len(opaque),checksum.digest())+packed+opaque


class Decode:
    def __init__(self):
        self.layers = []
        self.nodes = []

    def ref(self,table):
        idx, = U.unpack(take(self.m,4))
        check(idx<=len(table))
        return table[idx-1] if idx else None

    def auth(self,count):
        path = []
        for _ in range(count):
            node = self.ref(self.nodes)
            if node is None:
                node = take(self.o,32)
                if len(self.nodes)<NODES:
                    self.nodes.append(node)
            path.append(node)
        return b''.join(path)

    def vote(self,out):
        out.write(take(self.m,203))
        out.write(take(self.o,4544))
        out.write(take(self.m,83))
        out.write(take(self.o,PREFIX-96-4830))
        out.write(self.auth(3))
        for _ in range(2):
            part = self.ref(self.layers)
            if part is None:
                part = take(self.o,2144)+self.auth(8)
                if len(self.layers)<LAYERS:
                    self.layers.append(part)
            out.write(part)

    def frame(self,f,start,remaining):
        count,size,packed,opaque,digest = FRAME.unpack(take(f,FRAME.size))
        check(1<=count<=min(remaining,64) and size+opaque<=LIMIT)
        self.m = io.BytesIO(zstd(take(f,packed),size=size))
        self.o = io.BytesIO(take(f,opaque))
        checksum = hashlib.sha512()
        result = []
        budget = LIMIT
        for h in range(start,start+count):
            p,n = struct.unpack('<IB',take(self.m,5))
            budget -= p+n*VOTE
            check(n<=12 and budget>=0)
            out = io.BytesIO()
            out.write(take(self.m,p))
            for _ in range(n):
                self.vote(out)
            a = out.getvalue()
            check(layout(a,h)[:2]==(p,n))
            checksum.update(U.pack(len(a)))
            checksum.update(a)
            result.append((h,a))
        check(not self.m.read(1) and not self.o.read(1) and checksum.digest()==digest)
        return result

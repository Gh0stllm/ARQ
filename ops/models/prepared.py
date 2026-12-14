"""One independent local result per validator. Model execution never runs in a vote handler."""
import hashlib
import socket
import socketserver
import struct
from threading import Lock

RUNTIME = b'9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b'
MODELS = (
    (b'04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19',262208),
    (b'88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a',200064),
)


def validate(data):
    if type(data) is not bytes or not 40<=len(data)<=836:
        raise ValueError('bad descriptor')
    model,limit=data[:2]
    count=data[34]
    end=35+count*4
    if model>=len(MODELS) or not 1<=limit<=120 or not 1<=count<=80 or end>=len(data):
        raise ValueError('invalid job')
    cursor=data[end]
    if cursor>=limit or cursor%20 or len(data)!=end+1+cursor*4:
        raise ValueError('invalid cursor')
    prefix=list(struct.unpack('<%dI'%(count+cursor),data[35:end]+data[end+1:]))
    image,vocab=MODELS[model]
    if max(prefix)>=vocab:
        raise ValueError('invalid token')
    key=hashlib.sha3_256(b'ARQ_MODEL_WORK_V1'+RUNTIME+image+data).digest()
    return key,model,prefix,min(20,limit-cursor)


def parse(descriptor):
    key,data=descriptor.split()
    values=validate(bytes.fromhex(data))
    if values[0].hex()!=key:
        raise ValueError('bad key')
    return values


class Result:
    def __init__(self):
        self.lock=Lock()
        self.latest=()

    def prepare(self,descriptor,execute):
        key,model,prefix,count=parse(descriptor)
        if self.get(key):
            return
        ids=execute(model,prefix,count)
        if len(ids)!=count or any(type(x)!=int or x<0 or x>=MODELS[model][1] for x in ids):
            raise ValueError('invalid output')
        value=key+struct.pack('<%dI'%count,*ids)
        with self.lock:
            # A single preparation thread owns writes. Keep the previous
            # cursor available while a commit is finishing its local reads.
            self.latest=(value,)+self.latest[:1]

    def get(self,key):
        with self.lock:
            return next((x for x in self.latest if x[:32]==key),b'')


class Lookup(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.settimeout(.025)
        try:
            key=self.request.recv(32,socket.MSG_WAITALL)
            if len(key)==32 and not self.request.recv(1):
                self.request.sendall(self.server.result.get(key))
        except OSError:
            pass


class Local(socketserver.UnixStreamServer):
    def __init__(self,path,result):
        self.result=result
        super().__init__(str(path),Lookup)


def readiness(result):
    """A readiness hint only. The validator still derives its own state root."""
    if type(result)!=bytes or not 36<=len(result)<=112 or len(result)%4:
        return b''
    return result[:32]+hashlib.sha3_256(result).digest()


def select(key, observed):
    """A missing report always yields to payments. Only use pinned peer identities."""
    if type(key)!=bytes or len(key)!=32 or type(observed)!=dict or len(observed)!=12:
        return False
    if any(type(i)!=int or i not in range(12) for i in observed):
        return False
    rows=list(observed.values())
    return all(type(r)==bytes and len(r)==64 and r[:32]==key and r==rows[0] for r in rows)

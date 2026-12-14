"""Race read-only execution. A hint can schedule a preview, never a vote or an output."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
import socket
import struct
import threading
import time

TTL=18

def stream(group,wire,report):
    from opening import SOCKET
    c=http.client.HTTPConnection('localhost',timeout=16)
    try:
        c.sock=socket.socket(socket.AF_UNIX)
        c.sock.settimeout(16)
        c.sock.connect(SOCKET)
        c.request('POST','/prepare/'+str(group),wire,{'Content-Type':'application/octet-stream'})
        response=c.getresponse()
        if response.status!=200:return
        for _ in range(4):
            packet=response.read(33)
            if len(packet)!=33:return
            report(group,packet[0],packet[1:])
    finally:
        c.close()


class Round:
    def __init__(self,request,prefix,count,continuation):
        if (not 1<=count<=20 or not 1<=len(prefix)<=(199 if continuation else 80)
            or not all(type(t) is int and 0<=t<151936 for t in prefix)):
            raise ValueError('invalid slice')
        self.key=(request,tuple(prefix),count,continuation)
        self.frame=bytes([count])+struct.pack('<%dI'%len(prefix),*prefix)
        # An already active prompt must be reconstructed from a local checkpoint.
        self.wire=(bytes([64+count])+hashlib.sha256(self.frame).digest() if continuation
                   else bytes([32+count])+self.frame[1:])
        self.start=time.monotonic()
        self.lock=threading.Lock()
        self.seats={}
        self.conflict=False
        self.tokens=None

    def receive(self,group,seat,digest,tokens=None):
        with self.lock:
            if (type(seat) is not int or not 0<=seat<12 or seat//4!=group
                or seat in self.seats or len(digest)!=32 or
                (group==0)!=(tokens is not None)):
                self.conflict=True
                return
            if self.seats and digest!=next(iter(self.seats.values())):
                self.conflict=True
            self.seats[seat]=digest
            if tokens is not None:self.tokens=tokens

    def local(self,decode,seat):
        _,prefix,n,_=self.key
        tokens=tuple(decode(seat,prefix,n))
        if len(tokens)!=n or any(type(t) is not int or not 0<=t<151936 for t in tokens):
            raise ValueError('invalid tokens')
        digest=hashlib.sha256(self.frame+struct.pack('<%dI'%n,*tokens)).digest()
        self.receive(0,seat,digest,tokens)

    def ready(self,height):
        # Match the normal view-zero proposer in failover/coordination.py.
        turn=height-7
        leader=4*(turn%3)+(turn//3)%4
        with self.lock:
            if (self.conflict or time.monotonic()-self.start>=TTL or len(self.seats)<8
                or leader not in self.seats or not all(i in self.seats for i in range(4))):
                return None
            return self.tokens


class Race:
    def __init__(self,decode,remote=stream):
        self.pool=ThreadPoolExecutor(6)
        self.decode=decode
        self.remote=remote
        self.current=None
        self.jobs=[]

    def prepare(self,request,prefix,n,continuation):
        old=self.current
        if old and old.key==(request,tuple(prefix),n,continuation):
            if time.monotonic()-old.start<TTL:
                if not all(j.done() for j in self.jobs) or len(old.seats)==12:
                    return old
                if not old.conflict and len(old.seats)>=8 and all(i in old.seats for i in range(4)):
                    return old
                if time.monotonic()-old.start<2:return old
        r=self.current=Round(request,prefix,n,continuation)
        # Late messages retain only the old round. Never wait on them under the submit lock.
        self.jobs=[self.pool.submit(self.remote,g,r.wire,r.receive) for g in (1,2)]
        self.jobs.extend(self.pool.submit(r.local,self.decode,i) for i in range(4))
        return r

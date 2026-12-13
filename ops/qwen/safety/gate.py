"""Prepare one exact prefix outside the signing path. A miss leaves the payment batch alone."""
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path
import socket
import struct
import time

def decode(directory, seat, prefix, count, *, tuned=False):
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as c:
        c.settimeout(60)
        socket_name = f'tuned-{seat}' if tuned else f'seat-{seat}'
        c.connect(str(Path(directory)/socket_name))
        c.sendall(bytes([count])+struct.pack('<%dI'%len(prefix),*prefix))
        c.shutdown(socket.SHUT_WR)
        out=bytearray()
        while len(out)<=count*4:
            part=c.recv(count*4+1-len(out))
            if not part:
                break
            out.extend(part)
        tokens=struct.unpack('<%dI'%count,out)
        if any(t>=151936 for t in tokens):
            raise ValueError('bad token')
        return tokens

class Gate:
    """One producer per chain. Only a fresh four-seat match can enter proposal preview."""
    def __init__(self, directory, compute=decode):
        self.directory=directory
        self.compute=compute
        self.pool=ThreadPoolExecutor(max_workers=4)
        self.key=None
        self.jobs=()
    def prepare(self, prefix, count):
        if not (1<=len(prefix)<=319 and 1<=count<=20 and len(prefix)+count<=320
                and all(type(x) is int and 0<=x<151936 for x in prefix)):
            raise ValueError('bad inference slice')
        key=(tuple(prefix),count)
        if key==self.key:
            return
        if not all(j.done() for j in self.jobs):
            raise RuntimeError('previous slice still pending')
        self.key=key
        self.jobs=tuple(self.pool.submit(self.compute,self.directory,i,*key) for i in range(4))
    def select(self, prefix, count, deadline):
        if self.key!=(tuple(prefix),count):
            return None,'stale'
        wait(self.jobs,timeout=max(0,deadline-time.monotonic()))
        if time.monotonic()>deadline or not all(j.done() for j in self.jobs):
            return None,'deadline'
        try:
            outputs=[j.result() for j in self.jobs]
        except Exception:
            self.key=None
            return None,'unavailable'
        self.key=None
        if len(outputs)!=4 or any(row!=outputs[0] for row in outputs):
            return None,'disagreement'
        if len(outputs[0])!=count or any(type(t) is not int or not 0<=t<151936 for t in outputs[0]):
            return None,'invalid'
        return outputs[0],'ready'
    def close(self):
        self.pool.shutdown(cancel_futures=True)

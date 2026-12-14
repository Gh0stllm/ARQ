"""Precompute on the other eight tuned Qwen kernels before admitting a paid opening.
The hints cannot supply output IDs to a validator or replace signature verification.
"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
import json
import socket
import struct
import time

SOCKET='/run/arq-qwen-out/prepare.sock'


def encode(prefix,count):
    if (not 1<=len(prefix)<=80 or not 1<=count<=20 or
            not all(type(x) is int and 0<=x<151936 for x in prefix)):
        raise ValueError('invalid opening')
    return bytes([count])+struct.pack('<%dI'%len(prefix),*prefix)


def request(group,frame):
    c=http.client.HTTPConnection('localhost',timeout=16)
    try:
        c.sock=socket.socket(socket.AF_UNIX)
        c.sock.settimeout(16)
        c.sock.connect(SOCKET)
        c.request('POST','/prepare/'+str(group),frame,{'Content-Type':'application/octet-stream'})
        response=c.getresponse()
        if response.status!=200:
            raise RuntimeError('unavailable')
        return bytes.fromhex(json.loads(response.read(256))['digest'])
    finally:
        c.close()


class Openings:
    def __init__(self,call=request):
        self.pool=ThreadPoolExecutor(2)
        self.call=call
        self.frame=None
        self.jobs=[]
        self.started=0

    def prepare(self,frame):
        if self.jobs and not all(j.done() for j in self.jobs):
            return
        if self.frame==frame and time.monotonic()-self.started<22:
            return
        self.frame=frame
        self.started=time.monotonic()
        self.jobs=[self.pool.submit(self.call,i,frame) for i in (1,2)]

    def matches(self,frame,tokens):
        if (self.frame!=frame or len(self.jobs)!=2 or not all(j.done() for j in self.jobs)
                or len(tokens)!=frame[0] or time.monotonic()-self.started>=22):
            return False
        expected=hashlib.sha256(frame+struct.pack('<%dI'%len(tokens),*tokens)).digest()
        try:
            return all(j.result()==expected for j in self.jobs)
        except Exception:
            self.frame=None
            return False

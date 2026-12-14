"""Estimate a public answer's signed budget. Preview output never enters consensus."""
from concurrent.futures import ThreadPoolExecutor
import socket
import struct
import time

SOCKET='/run/arq-qwen-length/kernel'
END=(151643,151644,151645)
LIMITS=(20,40,60,80,100,120)


def decode(ids):
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(12)
        client.connect(SOCKET)
        client.sendall(bytes([20])+struct.pack('<%dI'%len(ids),*ids))
        client.shutdown(socket.SHUT_WR)
        with client.makefile('rb') as reader:
            return struct.unpack('<20I',reader.read(81))


def estimate(ids,step=decode):
    prefix=list(ids)
    for total in LIMITS[:-1]:
        part=step(prefix)
        if len(part)!=20 or any(type(i) is not int or not 0<=i<151936 for i in part):
            raise ValueError('bad preview')
        if any(i in END for i in part):
            return total
        prefix.extend(part)
    return 120


class Planner:
    """Look ahead one FIFO entry while validators finish the active question."""
    def __init__(self,compute=estimate):
        self.pool=ThreadPoolExecutor(1)
        self.compute=compute
        self.key=None
        self.job=None

    def poll(self,row):
        key=(row['id'],tuple(row['tokens']))
        if key!=self.key:
            if self.job and not self.job.done():
                return 120  # No unbounded backlog if the auxiliary worker is stuck.
            self.key=key
            self.begin=time.monotonic()
            self.job=self.pool.submit(self.compute,key[1])
        if not self.job.done():
            return 120 if time.monotonic()-self.begin>=18 else None
        try:
            limit=self.job.result()
            if type(limit) is int and limit in LIMITS:return limit
        except Exception:
            pass
        return 120

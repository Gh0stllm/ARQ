import socket
import tempfile
import threading
import unittest
from pathlib import Path
from prepared import Local, Result, readiness, select, validate, parse


def descriptor(n=0):
    d=bytes([0,23])+b'q'*32+bytes([1,1,0,0,0,n])+bytes(n*4)
    key=validate(d)[0]
    return key,key.hex()+' '+d.hex()


class Tests(unittest.TestCase):
    def test_does_not_block(self):
        started=threading.Event()
        release=threading.Event()
        def compute(model,ids,n):
            started.set()
            if not release.wait(3):
                raise ValueError('stalled preparation')
            return [17]*n
        key,d=descriptor()
        result=Result()
        worker=threading.Thread(target=result.prepare,args=(d,compute))
        worker.start()
        self.assertTrue(started.wait(1))
        self.assertEqual(result.get(key),b'')
        self.assertFalse(select(key,{i:readiness(result.get(key)) for i in range(12)}))
        release.set()
        worker.join()
        row=readiness(result.get(key))
        ready={i:row for i in range(12)}
        self.assertTrue(select(key,ready))
        self.assertFalse(select(descriptor(20)[0],ready))
        self.assertFalse(select(key,dict(ready,extra=row)))
        for i in range(12):
            self.assertFalse(select(key,{k:v for k,v in ready.items() if k!=i}))
            self.assertFalse(select(key,{**ready,i:key+b'z'*32}))

    def test_local_lookup(self):
        result=Result()
        k,d=descriptor(20)
        result.prepare(d,lambda m,ids,n: [2]*n)
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'lookup'
            with Local(path,result) as server:
                for q in [k,descriptor(0)[0]]:
                    with socket.socket(socket.AF_UNIX) as c:
                        c.connect(str(path))
                        c.sendall(q)
                        c.shutdown(socket.SHUT_WR)
                        server.handle_request()
                        self.assertEqual(c.recv(128),k+b'\x02\x00\x00\x00'*3 if q==k else b'')

    def test_recovery(self):
        k,d=descriptor()
        v=Result()
        v.prepare(d,lambda m,ids,n: [3]*n)
        v.prepare(d,lambda *args:self.fail('unexpected recompute'))
        cold=Result()
        self.assertEqual(cold.get(k),b'')
        cold.prepare(d,lambda m,ids,n: [3]*n)
        self.assertEqual(cold.get(k),v.get(k))
        for invalid in [-1,262208,True]:
            with self.assertRaises(ValueError):
                Result().prepare(d,lambda m,ids,n:[invalid]*n)
        with self.assertRaises(ValueError):
            parse(d[:-2]+'01')
        for n in [1,19,23,24]:
            with self.assertRaises(ValueError):
                descriptor(n)

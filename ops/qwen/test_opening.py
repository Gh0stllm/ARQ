from concurrent.futures import wait
from unittest import TestCase
from unittest.mock import patch
from execution import opening,warm_open
import struct
import hashlib


class OpeningTests(TestCase):
    def test_prefix(self):
        for ids in ([],[True],[151936],[-1],[3]*81):
            with self.assertRaises(ValueError):
                opening.encode(ids,20)
        for raw in (b'',b'\1',b'\0'+bytes(4),b'\1'+bytes(8)+b'!',b'\1'+b'\xff'*4):
            with self.assertRaises(ValueError):
                warm_open.validate(raw)
        warm_open.validate(opening.encode([151935]*80,20))

    def test_replies(self):
        f=opening.encode([2,3],1)
        d=hashlib.sha256(f+struct.pack('<I',1)).digest()
        def error(*args):
            raise OSError
        for fn,expected in [(lambda i,f:d,True),(lambda i,f:d if i==1 else b'bad',False),(error,False)]:
            g=opening.Openings(fn)
            self.addCleanup(g.pool.shutdown)
            g.prepare(f)
            wait(g.jobs,timeout=1)
            self.assertEqual(g.matches(f,[1]),expected)
            self.assertFalse(g.matches(f,[2]))
            self.assertFalse(g.matches(opening.encode([3,2],1),[1]))
            with patch.object(g,'started',g.started-23):
                self.assertFalse(g.matches(f,[1]))

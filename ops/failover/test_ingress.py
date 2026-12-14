import io
import os
import unittest
import zlib
import tempfile
from pathlib import Path
from unittest.mock import patch
from ingress import send_payload, receive_payload, BOUNDS, HEADER, select


class Stream(io.BytesIO):
    sendall = io.BytesIO.write


class Transport(unittest.TestCase):
    def decode(self, data, kind='body'):
        return receive_payload(Stream(data), kind, Stream.read)

    def test_all_bounds(self):
        for kind, size in BOUNDS.items():
            for data in [b'', b'x'*size, os.urandom(min(size, 800000))]:
                conn = Stream()
                send_payload(conn, kind, data)
                self.assertEqual(self.decode(conn.getvalue(),kind), data or None)
            with self.assertRaises(ValueError):
                send_payload(Stream(), kind, b'x'*(size+1))

    def test_malformed(self):
        packed = zlib.compress(b'z'*1000000)
        for payload in (HEADER.pack(0,36000001,36000001),HEADER.pack(2,1,1)+b'a',
                        HEADER.pack(0,5,5)+b'x', HEADER.pack(1,2000,len(packed))+packed,
                        HEADER.pack(1,1000000,len(packed)+1)+packed+b'x',
                        HEADER.pack(1,1000000,len(packed)-1)+packed[:-1]):
            with self.assertRaises(ValueError):
                self.decode(payload)

    def test_durable_choice(self):
        with tempfile.TemporaryDirectory() as work:
            root=Path(work)
            (root/'rounds').mkdir()
            def run(body):
                with patch('ingress.agreement',return_value=(0,body)):
                    return select(root,root,'v',0,44,bytes([9])*32,0,None,None,None,None)
            self.assertEqual(run(b'x'),(0,b'x'))
            self.assertEqual(run(b'x'),(0,b'x'))
            self.assertRaises(ValueError,run,b'y')
            (root/'rounds/44/proposal.db').unlink()
            self.assertRaises(ValueError,run,b'x')

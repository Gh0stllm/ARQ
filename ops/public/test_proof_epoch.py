"""Archive framing and routing only. Signature tests live in evm/epoch-certificate.test.mjs."""
import hashlib
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import proof_archive as pa


class Epoch(unittest.TestCase):
    def build(self, seats=range(4,12)):
        legacy=b''.join(struct.pack('<H',i)+bytes(3310) for i in seats)
        header=pa.MAGIC+struct.pack('<QQI',100,0,1)+b'x'
        votes={}
        for i in seats:
            prefix=pa.DOMAIN+bytes(32)+bytes.fromhex('22'*32)+struct.pack('<QQ',100,0)+bytes.fromhex('11'*32)
            votes[i]=prefix+bytes(202-len(prefix))+bytes([i])+bytes(pa.VOTE_SIZE-203)
        n=bytes([len(seats)])
        return header+n+legacy+n+b''.join(votes.values()),votes

    def test_epoch(self):
        cert,votes=self.build()
        with self.assertRaises(ValueError):
            pa.unpack(cert,100)
        with patch.object(pa,'ACTIVATION',(100,'11'*32,'22'*32)):
            with tempfile.TemporaryDirectory() as tmp:
                view=Path(tmp)
                (view/'archives').mkdir()
                (view/'archives/100.commit').write_bytes(cert)
                info=dict(height=100,archive_sha256=hashlib.sha256(cert).hexdigest())
                for i in (10,11):
                    self.assertEqual(pa.proof_part(view,info,f'{i}.vote'),votes[i])
                for name in ('1.vote','01.vote','12.vote','../1.vote'):
                    self.assertRaises(FileNotFoundError,pa.proof_part,view,info,name)
            self.assertEqual(pa.profile(99)[:2],(4,3))
            self.assertRaises(ValueError,pa.unpack,self.build(range(5,12))[0],100)
            self.assertRaises(ValueError,pa.unpack,cert[:-1],100)
            bad=bytearray(cert)
            bad[41:43]=bad[3353:3355]
            self.assertRaises(ValueError,pa.unpack,bad,100)
        with patch.object(pa,'ACTIVATION',(100,'33'*32,'22'*32)):
            self.assertRaises(ValueError,pa.unpack,cert,100)

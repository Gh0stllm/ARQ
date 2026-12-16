import hashlib
import io
import json
from pathlib import Path
import random
import tempfile
import unittest

import hints2
from test_ahp import fixture
import window2


class WindowTests(unittest.TestCase):
    def test_hint_boundaries(self):
        rng = random.Random(2026)
        for count in range(76):
            for positions in (range(count),range(2048-count,2048),sorted(rng.sample(range(2048),count))):
                raw = bytearray(83)
                for i,x in enumerate(positions):
                    raw[i] = x%256
                    for j in range(75+x//256,83):
                        raw[j] += 1
                packed = hints2.pack(bytes(raw))
                self.assertNotEqual(packed[0],255)
                self.assertEqual(hints2.unpack(io.BytesIO(packed)),raw)
        for raw in (bytes([255])*83, bytes([1])+bytes(82)):
            packed = hints2.pack(raw)
            self.assertEqual(packed[0],255)
            self.assertEqual(hints2.unpack(io.BytesIO(packed)),raw)
        for bad in (bytes([76]),b'\x01\xff\xff',bytes([75])):
            with self.assertRaises(ValueError):
                hints2.unpack(io.BytesIO(bad))

    def test_window(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            out = folder/'bench'
            (folder/'blocks').mkdir()
            (folder/'archives').mkdir()
            for h in range(100,117):
                raw = fixture(h,8)
                (folder/'archives'/f'{h}.commit').write_bytes(raw)
                (folder/'blocks'/f'{h}.json').write_text(json.dumps(
                    dict(height=h,archive_sha256=hashlib.sha256(raw).hexdigest())))
            report = window2.window(folder,100,116,out)
            for name in ('ahp1','ahp2','ahp2h'):
                path = out/(name+'.bin')
                self.assertEqual(window2.digest_range(window2.archive(path)),report['audit'])
                with path.open('ab') as f:
                    f.write(b'x')
                with self.assertRaises(ValueError):
                    list(window2.archive(path))
            idx = (out/'window.index').read_bytes()
            root = bytes.fromhex(report['root'])
            proof = (out/'100.proof').read_bytes()
            window2.opening(idx,root,100,fixture(100,8),proof)
            with self.assertRaises(ValueError):
                window2.opening(idx,root,101,fixture(101,8),proof)
            with self.assertRaises(ValueError):
                window2.opening(bytes(16)+idx[16:],root,100,fixture(100,8),proof)


if __name__=='__main__':
    unittest.main()

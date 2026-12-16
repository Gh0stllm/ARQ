import hashlib
import io
import json
import struct
import tempfile
import unittest
from pathlib import Path

import ahp
import bitcoin_cost


def fixture(h, n=4, body=b'ARQ'):
    v1 = h <= 3
    start = (b'ARQ_LOCAL_COMMIT_V1' if v1 else b'ARQ_LOCAL_COMMIT_V2')
    a = start + struct.pack('<QQI', h, 0, len(body)) + body + bytes([n]) + bytes(3312*n)
    if not v1:
        a += bytes([n])
        for seat in range(n):
            a += hashlib.shake_256(struct.pack('<II', h, seat)).digest(ahp.PREFIX)
            a += bytes([seat])*2400 + bytes([seat+1])*2400
    return a


class Tests(unittest.TestCase):
    def test_disk(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            for sub in ('blocks', 'archives', 'early'):
                (root/sub).mkdir()
            blocks = {}
            for h in range(1, 69):
                a = fixture(h, 8 if h > 64 else 4)
                blocks[h] = a
                info = dict(height=h)
                if h <= 3:
                    (root/'early'/str(h)).write_bytes(a)
                else:
                    info['archive_sha256'] = hashlib.sha256(a).hexdigest()
                    (root/'archives'/f'{h}.commit').write_bytes(a)
                (root/'blocks'/f'{h}.json').write_text(json.dumps(info))
            path = root/'history.ahp'
            with path.open('xb') as out:
                ahp.run(root, root/'early', 1, 68, out)
            ahp.restore(path, root/'restore')
            for h, a in blocks.items():
                self.assertEqual(a, (root/'restore'/f'{h}.commit').read_bytes())
            with self.assertRaises(FileExistsError):
                ahp.restore(path, root/'restore')
            (root/'archives/4.commit').write_bytes(b'changed')
            with self.assertRaises(ValueError):
                ahp.source(root, None, 4, ahp.Counter())
            path.write_bytes(path.read_bytes() + b'!')
            with self.assertRaises(ValueError):
                ahp.restore(path, root/'extra')

    def test_corruption(self):
        batch = [(79125, fixture(79125, 8))]
        stats = ahp.Counter()
        frame = ahp.encode(batch, {}, stats)
        self.assertGreater(stats['references'], 0)
        for bad in (frame[:-1], frame[:-1]+bytes([frame[-1]^1]), b'', bytes(48)):
            with self.assertRaises(ValueError):
                ahp.decode(io.BytesIO(bad), [], 79125, 1)
        with self.assertRaises(ValueError):
            ahp.decode(io.BytesIO(frame), [], 79126, 1)

    def test_large(self):
        batch = [(9, fixture(9, 4, bytes(36000000)))]
        frame = ahp.encode(batch, {}, ahp.Counter())
        self.assertEqual(batch, ahp.decode(io.BytesIO(frame), [], 9, 1))

    def test_fee_boundaries(self):
        q = bitcoin_cost.quote
        self.assertEqual(q(390000)['pairs'], 1)
        self.assertEqual(q(390001)['pairs'], 2)
        self.assertEqual(q(390000)['vbytes'], 98312)
        self.assertEqual(q(1)['checkpoint_vbytes'], 197)
        self.assertEqual(q(780000)['vbytes'], 2*q(390000)['vbytes'])
        with self.assertRaises(ValueError):
            q(0)


if __name__ == '__main__':
    unittest.main()

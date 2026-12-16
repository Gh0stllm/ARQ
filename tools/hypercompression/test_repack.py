import tempfile
import unittest
from pathlib import Path

import ahp
import repack
from test_ahp import fixture


class Repack(unittest.TestCase):
    def test_repack(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            src, dst = root/'raw.ahp', root/'small.ahp'
            table = {}
            with src.open('xb') as f:
                f.write(ahp.HEADER.pack(ahp.MAGIC, 4, 8))
                for h in range(4, 9):
                    f.write(ahp.encode([(h, fixture(h))], table, ahp.Counter()))
            repack.optimize(src, dst)
            self.assertLessEqual(dst.stat().st_size, src.stat().st_size)
            ahp.restore(dst, root/'out')
            for h in range(4, 9):
                self.assertEqual((root/'out'/f'{h}.commit').read_bytes(), fixture(h))

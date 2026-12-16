import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import ahp
import codec2
import run2
import tree2
from test_ahp import fixture


class Archive(unittest.TestCase):
    def test_restore(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root/'blocks').mkdir()
            (root/'archives').mkdir()
            for h in range(1,68):
                a = fixture(h,4 if h<65 else 8)
                (root/'archives'/f'{h}.commit').write_bytes(a)
                (root/'blocks'/f'{h}.json').write_text(json.dumps(
                    dict(height=h,archive_sha256=hashlib.sha256(a).hexdigest())))
            archive = root/'data'
            with archive.open('xb') as out:
                r = run2.run(root,None,67,out)
            self.assertEqual(r['packed'],archive.stat().st_size)
            self.assertEqual(r['packed_sha512'],hashlib.sha512(archive.read_bytes()).hexdigest())
            run2.restore(archive,root/'out')
            for h in range(1,68):
                self.assertEqual((root/'archives'/f'{h}.commit').read_bytes(),
                                 (root/'out'/f'{h}.commit').read_bytes())
            with self.assertRaises(FileExistsError):
                run2.restore(archive,root/'out')
            archive.write_bytes(archive.read_bytes()[:-1])
            with self.assertRaises(ValueError):
                run2.restore(archive,root/'truncated')

    def test_tables(self):
        with patch.object(codec2,'LAYERS',1), patch.object(codec2,'NODES',2):
            e,d = codec2.Encode(),codec2.Decode()
            for h in (4,5,6):
                raw = fixture(h,12)
                frame = e.frame([(h,raw)],ahp.Counter())
                self.assertEqual(d.frame(io.BytesIO(frame),h,1),[(h,raw)])
                if h==4:
                    for bad in (frame[:-1],frame[:-1]+bytes([frame[-1]^1]),bytes(80)):
                        with self.assertRaises(ValueError):
                            codec2.Decode().frame(io.BytesIO(bad),h,1)

    def test_large(self):
        a = fixture(9,4,bytes(36000000))
        f = codec2.Encode().frame([(9,a)],ahp.Counter())
        self.assertEqual(codec2.Decode().frame(io.BytesIO(f),9,1),[(9,a)])

    def test_tree(self):
        for n in (1,7,8,9,16,17,31,32,33,65):
            leaves = [tree2.leaf(h,bytes([h])) for h in range(1,n+1)]
            root,index,levels = tree2.build(leaves)
            self.assertEqual(tree2.read_index(index),root)
            for h in range(1,n+1):
                path = tree2.opening(levels,h)
                tree2.verify(root,n,h,bytes([h]),path)
                for bad in (path[:-1],bytes(len(path))):
                    with self.assertRaises(ValueError):
                        tree2.verify(root,n,h,bytes([h]),bad)
                with self.assertRaises(ValueError):
                    tree2.verify(root,n,h,b'bad',path)
                with self.assertRaises(ValueError):
                    tree2.verify(root,n+1,h,bytes([h]),path)
            with self.assertRaises(ValueError):
                tree2.read_index(index+b'!')
            self.assertNotEqual(tree2.read_index(index[:-1]+bytes([index[-1]^1])),root)


if __name__=='__main__':
    unittest.main()

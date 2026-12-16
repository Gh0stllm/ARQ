import hashlib
import io
import os
from pathlib import Path
import unittest
import ahp
import forest


class Tests(unittest.TestCase):
    def test_domain_and_bounds(self):
        f=forest.Forest(bytes(768))
        for msg in (bytes(203),forest.DOMAIN+bytes(185)+bytes([12])):
            with self.assertRaises(ValueError):
                f.walk(msg,bytes(32),None)
        for head in (b'', ahp.HEADER.pack(forest.MAGIC,95515,95514),
                     ahp.HEADER.pack(forest.MAGIC,95515,105115)):
            with self.assertRaises(ValueError):
                list(forest.read(io.BytesIO(head)))

    def test_counted_omissions(self):
        public=bytes(768)
        state=forest.Forest(public)
        msg=forest.DOMAIN+bytes(186)
        encoded=[]
        def feed(value,size,label):
            encoded.append((value is not None,label))
            return value if value is not None else bytes(size)
        state.walk(msg,bytes(32),feed)
        self.assertEqual(len(encoded),27)
        self.assertTrue(all(not hit for hit,_ in encoded))
        encoded.clear()
        state.walk(msg,bytes(32),feed)
        self.assertTrue(all(hit for hit,_ in encoded))

    @unittest.skipUnless(os.getenv('ARQ_VIEW'),'local public files required')
    def test_real(self):
        path=Path(os.environ['ARQ_VIEW'])
        buf=io.BytesIO()
        s=forest.pack(path,95515,95714,buf)
        self.assertGreater(s['derived'],0)
        raw=buf.getvalue()
        self.assertEqual(s['bytes'],len(raw))
        for h,a in forest.read(io.BytesIO(raw)):
            self.assertEqual(a,(path/'archives'/f'{h}.commit').read_bytes())
        for bad in (raw[:-1],raw+b'x',raw[:-1]+bytes([raw[-1]^1])):
            with self.assertRaises(ValueError):
                list(forest.read(io.BytesIO(bad)))


if __name__=='__main__':
    unittest.main()

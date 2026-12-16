from random import Random
import struct
import unittest
from sealpack import encode,decode,P,HEAD


class SealTests(unittest.TestCase):
    def test_boundaries(self):
        rng=Random(26)
        for n in (1,2,3,4,5,91,160,161,319,320,641,20000):
            for b in (rng.randbytes(n),bytes(n),b'abcdefgh'*n,
                      struct.pack('<4I',0,P-1,P,2**32-1)*n,
                      struct.pack(f'<{n}I',*(rng.randrange(P) for _ in range(n)))):
                coded,_=encode(b)
                self.assertLessEqual(len(coded),len(b)+HEAD.size)
                self.assertEqual(decode(coded),b)

    def test_corrupt(self):
        encoded,_=encode(b'abcd'*1000)
        for data in (encoded[:-1],encoded+b'!',encoded[:HEAD.size],b''):
            with self.assertRaises(ValueError):
                decode(data)
        for pos in (0,8,12,16,HEAD.size,-1):
            a=bytearray(encoded)
            a[pos]^=1
            with self.assertRaises(ValueError):
                decode(bytes(a))


if __name__=='__main__':
    unittest.main()

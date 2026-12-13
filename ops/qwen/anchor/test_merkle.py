import unittest
from merkle import LIMIT, digest, number, path, tree, verify


class Inclusion(unittest.TestCase):
    def test_boundaries(self):
        for n in (1,2,3,5,7,8,9,28,1025,LIMIT):
            leaves = [digest(b'test',number(i)) for i in range(n)]
            payload, levels = tree(leaves)
            self.assertEqual(len(payload),41)
            for i in {0,n//2,n-1}:
                branch = path(levels,i)
                self.assertTrue(verify(payload,leaves[i],i,branch))
                self.assertFalse(verify(payload,leaves[i],i^1,branch))
                self.assertFalse(verify(payload,leaves[i],i,branch+[bytes(32)]))
                self.assertFalse(verify(payload,bytes(32),i,branch))
                if branch:
                    self.assertFalse(verify(payload,leaves[i],i,branch[:-1]))
                    self.assertFalse(verify(payload,leaves[i],i,[bytes(32)]+branch[1:]))
                for offset in (0,4,5,8,9,40):
                    invalid = bytearray(payload)
                    invalid[offset] ^= 1
                    self.assertFalse(verify(invalid,leaves[i],i,branch))

    def test_invalid_batches(self):
        for roots in ([],[bytes(31)],[bytes(33)],[bytes(32)]*2,
                      [digest(b'test',number(i)) for i in range(LIMIT+1)]):
            with self.assertRaises(ValueError):
                tree(roots)


if __name__ == '__main__':
    unittest.main()

import itertools
import random
import unittest
from cold import decode, shards


class ErasureTests(unittest.TestCase):
    def test_odd_and_even_lengths_and_every_pair_order(self):
        rng=random.Random(256)
        for length in [1,2,3,255,256,509,512,1023,1024,65537]:
            raw=bytes(rng.randrange(256) for _ in range(length))
            parts=shards(raw)
            for i,j in itertools.permutations(range(4),2):
                self.assertEqual(decode(i,parts[i],j,parts[j])[:length],raw)

    def test_duplicate_or_mismatched_shares(self):
        with self.assertRaises(ValueError):
            decode(1,b'a',1,b'a')
        with self.assertRaises(ValueError):
            decode(0,b'a',2,b'ab')


if __name__=='__main__':
    unittest.main()

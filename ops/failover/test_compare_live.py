import json
import unittest

from compare_live import compare


class CrossCheck(unittest.TestCase):
    def setUp(self):
        self.rows = [dict(height=h, root=f'{h:064x}', profile='ARQ_CAT5_BLOCK_V1',
                          votes=4, seats=list(range(4)), proposed_at_unix=h*5)
                     for h in range(100,116)]
        self.logs = [[json.dumps(dict(height=b['height'], root=b['root'], seat=i,
                                     voting=False,ms=60))
                      for b in self.rows for i in range(start,start+4)] for start in (4,8)]

    def test_agreement(self):
        result = compare(self.rows, self.logs)
        self.assertEqual((result['comparisons'],result['meanSeconds']),(128,5.0))

    def test_inconsistent(self):
        self.logs[0][8] = self.logs[0][8].replace('000066','000067')
        with self.assertRaises(ValueError):
            compare(self.rows,self.logs)

    def test_missing(self):
        del self.logs[1][17]
        with self.assertRaises(ValueError):
            compare(self.rows,self.logs)

    def test_false_vote(self):
        self.logs[1][11] = self.logs[1][11].replace('false','true')
        with self.assertRaises(ValueError):
            compare(self.rows,self.logs)

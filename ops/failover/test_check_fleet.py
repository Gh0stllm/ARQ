"""Synthetic log tests for the eight-vote rehearsal checker."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from check_fleet import check

def sample(k):
    first=7+4*k
    cut=100+(first-5)*5+1
    lines=[f'ready {k} 90 100 quorum 8',f'host gap {first-1} {cut} {cut+11.5}',
           'minority gap 171 181','history '+'a'*128,'compression 20000 10100 six pairs ok']
    for i in range(4*k,4*k+4):
        lines.append(f'seat={i} certified_height=24 root='+'b'*64)
        events=[]
        for h in range(4,25):
            recovering=h in (first,first+1)
            t=100+(h-4)*5+(10 if h>=19 else 0)
            if recovering:
                t=cut+12+(h-first)*.1
            events.append([i,h,t,'replay' if recovering else 'vote',8,8,0.1])
        lines.append('events '+json.dumps(events))
    return lines+[f'PASS {k}']

class Checker(unittest.TestCase):
    def setUp(self):
        self.logs=[sample(i) for i in range(3)]
    def verify(self):
        with tempfile.TemporaryDirectory() as tmp,contextlib.redirect_stdout(io.StringIO()):
            paths=[]
            for i,rows in enumerate(self.logs):
                path=Path(tmp)/str(i)
                path.write_text('\n'.join(rows))
                paths.append(path)
            return check(paths,8)
    def test_success(self):
        self.assertEqual(self.verify()['ordinary_mean_s'],5)
    def test_early_minority_commit(self):
        self.logs[2][6]=self.logs[2][6].replace('19, 185,','19, 179,')
        self.assertRaises(AssertionError,self.verify)
    def test_missing_archive_check(self):
        self.logs[1].pop(4)
        self.assertRaises(AssertionError,self.verify)
    def test_missing_signature(self):
        self.logs[0][6]=self.logs[0][6].replace(', 8, 8, 0.1',', 8, 7, 0.1',1)
        self.assertRaises(AssertionError,self.verify)
    def test_wrong_recovery(self):
        self.logs[0][6]=self.logs[0][6].replace('"replay"','"vote"',1)
        self.assertRaises(AssertionError,self.verify)
    def test_divergence(self):
        self.logs[2][3]='history '+'c'*128
        self.assertRaises(AssertionError,self.verify)

if __name__=='__main__':
    unittest.main()

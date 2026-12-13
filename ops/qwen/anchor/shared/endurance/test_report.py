import unittest
from report import compare_slots, observations, stats


class Timing(unittest.TestCase):
    def test_percentile(self):
        self.assertEqual(stats(list(range(1,41)))['p95'],38)

    def test_pairing(self):
        expected=[dict(event='timed_start',unix=1000)]
        rows=[]
        for i in range(120):
            anchored=i%4 in (0,3)
            expected.append(dict(event='block',height=i+6,extra=55 if anchored else 0))
            when=1000+i*5+.1
            rows.append(dict(height=100+i,proposed=when,committed=when+3+.125*anchored))
        result=compare_slots(expected,rows)
        self.assertEqual(result['matched_pairs'],60)
        self.assertEqual(result['paired_difference']['mean'],.125)
        rows[2]['proposed']+=2
        self.assertEqual(compare_slots(expected,rows[1:])['matched_pairs'],58)
        self.assertEqual(compare_slots(expected,[])['matched_pairs'],0)

    def test_invalid_window(self):
        block=dict(event='block',height=8,votes=4,published=103,interval=5,gap=5,root='12'*32,archive='ef'*32)
        timing=dict(event='timing',height=8,transactions=3,proposed=100,committed=[102]*4)
        self.assertEqual(len(observations([block,timing])),1)
        for faulty in [dict(block,votes=3),dict(block,interval=6),dict(block,gap=8),dict(block,published=105)]:
            with self.assertRaises(AssertionError):
                observations([faulty,timing])
        with self.assertRaises(AssertionError):
            observations([block,timing,block,timing])


if __name__=='__main__':
    unittest.main()

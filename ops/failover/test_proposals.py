"""Crash-only ordering tests. Consensus signatures are checked separately in Rust."""
import itertools
import json
import unittest
from proposals import BURN_SIZE, preview, SIZE, leader, chosen, inherited, validate_state

A='11'*SIZE
B='22'*SIZE

class Proposals(unittest.TestCase):
    def test_promises_required(self):
        rows={i:[3,-1,''] for i in range(7)}
        self.assertRaises(ValueError,inherited,rows,3)
        rows[7]=[2,-1,'']
        self.assertRaises(ValueError,inherited,rows,3)
        rows[7]=[3,-1,'']
        self.assertEqual(inherited(rows,3),b'')

    def test_duplicate_or_mixed_ballots_do_not_count(self):
        rows={i:[2,1,A] for i in range(7)}
        for last in ([2,0,A],[2,1,B],[2,-1,'']):
            rows[7]=last
            self.assertIsNone(chosen(rows))
        rows[7]=[2,1,A]
        self.assertEqual(chosen(rows),(1,A))
        self.assertEqual(inherited(rows,2),bytes.fromhex(A))

    def test_all_eight_seat_recoveries(self):
        for surviving in itertools.combinations(range(12),8):
            rows={i:([2,1,A] if i<8 else [2,0,B]) for i in surviving}
            self.assertEqual(inherited(rows,2),bytes.fromhex(A))

    def test_malformed_or_conflicting_accepted(self):
        for row in [[0,1,A],[1,1,''],[1,-1,A],[False,-1,''],[3,1,'00']]:
            self.assertRaises(ValueError,validate_state,json.dumps(row))
        rows={i:[3,1,A] for i in range(7)}
        rows[7]=[3,1,B]
        self.assertRaises(ValueError,inherited,rows,3)

    def test_mixed_burn_workload(self):
        burn='33'*BURN_SIZE
        self.assertEqual(validate_state(json.dumps([1,1,burn])),[1,1,burn])
        self.assertRaises(ValueError,validate_state,json.dumps([1,1,burn+'00']))
        raw=bytearray(BURN_SIZE)
        raw[114]=10
        raw[82]=7
        self.assertFalse(preview(raw,None,7))
        self.assertFalse(preview(raw,None,8,True))
        self.assertFalse(preview(bytes(SIZE),None,7,True))

    def test_rotation(self):
        for h in range(4,25):
            self.assertEqual({leader(h,v) for v in range(12)},set(range(12)))
            self.assertEqual(len({leader(h,v)//4 for v in range(3)}),3)
        for k in range(3):
            self.assertEqual(leader(7+k*4,0)//4,k)

if __name__=='__main__':
    unittest.main()

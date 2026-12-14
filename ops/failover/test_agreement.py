import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from coordination import Round, REPORT, leader, digest
from agreement import agreement


class Local(Round):
    def _preview(self, body):
        if body not in (b'x',b'y'):
            raise ValueError('invalid candidate')
        return digest(body)


class TestAgreement(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.seats = [Local(Path(tmp.name)/str(i),i,55,bytes([1])*32,'v','.','.')
                      for i in range(12)]
        for seat in self.seats:
            seat.create()
        self.primary = leader(55,0)
        self.p = self.seats[self.primary]
        promises = [(i,s.prepare(0)) for i,s in enumerate(self.seats)]
        self.p.offer(0,promises,lambda _: b'x')
        self.acks = [(i,s.accept(self.primary,0,b'x')) for i,s in enumerate(self.seats[:8])]

    def test_previous_round_still_decides(self):
        reports = [(i,s.prepare(i+1)) for i,s in enumerate(self.seats[:8])]
        self.assertEqual(self.p.decision(reports,b'x'),b'x')
        for rows in (reports[:7],reports[:7]+[reports[1]],
                     reports[:7]+[(8,reports[-1][1])],
                     reports[:7]+[(7,reports[-1][1][1:])]):
            self.assertRaises(ValueError,self.p.decision,rows,b'x')
        self.assertRaises(ValueError,self.p.decision,reports,b'y')

    def test_mixed_ballots_cannot_select(self):
        s=self.seats[7]
        s.prepare(1)
        ack=s.accept(leader(55,1),1,b'x')
        self.assertRaises(ValueError,self.p.decision,self.acks[:7]+[(7,ack)],b'x')

    def test_restart_after_accept(self):
        state=self.seats[11]
        with patch('agreement.time.monotonic',return_value=1.0):
            self.assertEqual(agreement(state,1,lambda _:self.fail(),lambda *_:None,
                             lambda _:self.acks,lambda *_:b'x',lambda:False),(0,b'x'))

    def test_pin_scope(self):
        state=self.seats[11]
        for i,wire in self.acks:
            scope,who,v,a,tx=REPORT.unpack(wire)
            wrong=REPORT.pack(bytes(32),who,v,a,tx)
            self.assertRaises(ValueError,state.decision,self.acks[:i]+[(i,wrong)]+self.acks[i+1:],b'x')


if __name__=='__main__':
    unittest.main()

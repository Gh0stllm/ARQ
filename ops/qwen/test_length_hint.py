import threading
from unittest import TestCase
from unittest.mock import patch
from execution.length_hint import estimate, Planner, END
from safety.sponsor import public_call, CONSENT

class LengthTest(TestCase):
    def test_whole_steps(self):
        for end in (0,1,19,20,39,40,59,60,80,99,100,119,120):
            output=[3]*120
            if end<120:output[end]=END[1]
            def step(prefix):
                self.assertEqual(prefix,[1]+output[:len(prefix)-1])
                return output[len(prefix)-1:len(prefix)+19]
            n=estimate([1],step)
            self.assertEqual(n,min(120,20*(1+end//20)))
            raw,fee=public_call([1],CONSENT,n)
            self.assertEqual(raw[15],n)
            self.assertEqual(fee,180000+110000*n)
        self.assertRaises(ValueError,estimate,[1],lambda _: [0]*19)
        self.assertRaises(ValueError,estimate,[1],lambda _: [151936]*20)

    def test_deadline_and_fallback(self):
        unblock=threading.Event()
        p=Planner(lambda x:20 if unblock.wait(2) else 40)
        self.addCleanup(p.pool.shutdown)
        self.addCleanup(unblock.set)
        row=dict(id='a',tokens=[2])
        self.assertIsNone(p.poll(row))
        with patch.object(p,'begin',p.begin-19):
            self.assertEqual(p.poll(row),120)
        self.assertEqual(p.poll(dict(row,id='b')),120)
        unblock.set()
        p.job.result(timeout=1)
        self.assertEqual(p.poll(row),20)
        for compute in (lambda x:10,lambda x:1/0):
            p.compute=compute
            row=dict(row,id=row['id']+'a')
            p.poll(row)
            from concurrent.futures import wait
            wait([p.job])
            self.assertEqual(p.poll(row),120)

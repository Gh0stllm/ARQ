import unittest,time,tempfile,sqlite3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch
from sponsor import Budget,CONSENT,CAP,public_call
from gate import Gate

class Policy(unittest.TestCase):
    def test_limits(self):
        self.assertEqual(CAP,1000*10**9)
        self.assertEqual(public_call([10]*20,CONSENT)[1],14900000)
        for tokens,consent in (([],CONSENT),([7],None),([7],True),([3]*81,CONSENT),([151936],CONSENT)):
            with self.assertRaises(ValueError):public_call(tokens,consent)
    def test_budget(self):
        with tempfile.TemporaryDirectory() as d,patch('sponsor.CAP',14900000):
            b=Budget(Path(d)/'daily')
            def take(i):
                try:return (i,b.reserve(bytes([i])*32,[11]*20,CONSENT))
                except ValueError:return None
            with ThreadPoolExecutor(8) as workers:
                success=list(filter(None,workers.map(take,range(8))))
            self.assertEqual(len(success),1)
            i,(args,fee)=success[0]
            key=bytes([i])*32
            with self.assertRaises(ValueError):b.confirm(key,args,fee-1)
            now=int(time.time())
            with patch('sponsor.time.time',return_value=now+90000):
                self.assertIsNone(take(10))
                b.confirm(key,args,fee)
            with patch('sponsor.time.time',return_value=now+176401):
                b.confirm(key,args,fee)  # restart after recording the fee must preserve its original time
                with self.assertRaises(sqlite3.IntegrityError):take(i)
                self.assertIsNotNone(take(10))
    def test_guard(self):
        def worker(_,seat,prefix,count):
            if prefix[0]==1 and seat==3:raise TimeoutError()
            return ((seat if prefix[0]==2 else 777),)*count
        g=Gate('',worker)
        try:
            for x,state in enumerate(('ready','unavailable','disagreement')):
                g.prepare([x],20)
                self.assertEqual(g.select([x],20,time.monotonic()-1)[1],'deadline')
                self.assertEqual(g.select([x+1],20,time.monotonic()+1)[1],'stale')
                self.assertEqual(g.select([x],20,time.monotonic()+1)[1],state)
                self.assertEqual(g.select([x],20,time.monotonic()+1)[1],'stale')
            with self.assertRaises(ValueError):g.prepare([1],21)
        finally:g.close()

if __name__=='__main__':unittest.main()

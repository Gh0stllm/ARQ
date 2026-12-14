"""Exercise the actual single-writer sponsor queue with no wallet or network."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock,patch
from safety import sponsor
from execution import guard_health

with patch.dict(sys.modules,dict(sponsor=sponsor,guard_health=guard_health,restore=Mock(),qwen_execution=Mock())):
    from execution import sign_service as service


def question(i):
    return dict(id=f'{i:064x}',client=f'{i:064x}',consent=sponsor.CONSENT,tokens=[i])


class Queue(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        home=Path(folder.name)
        override=patch.multiple(service,HOME=home,ACTIVE=home/'active',PENDING=home/'pending',
                                WAITING=home/'queue',update=Mock(),start=Mock(side_effect=self.begin))
        override.start()
        self.addCleanup(override.stop)
        self.started=[]
        self.begin(question(0))

    def begin(self,row):
        self.started.append(row['id'])
        job=dict(id=row['id'],state='running')
        service.save(service.ACTIVE,job)
        return 202,job

    def finish(self):
        job=json.loads(service.ACTIVE.read_bytes())
        service.save(service.result(job['id']),dict(job,state='complete'))
        service.ACTIVE.unlink()

    def test_burst(self):
        for i in range(1,1001):
            req=question(i)
            code,body=service.answer(req)
            if i<=8:
                self.assertEqual(code,202)
                self.assertEqual(body['ahead'],i)
                self.assertNotIn('tokens',body)
                self.assertNotIn('client',body)
                self.assertEqual(service.answer(req),(code,body))
            else:self.assertEqual(code,429)
        self.assertEqual(len(self.started),1)
        self.assertEqual(service.answer(dict(question(2),tokens=[5]))[0],409)
        for i in range(1,9):
            self.finish()
            service.tick()
            service.tick()
            self.assertEqual(self.started,[question(j)['id'] for j in range(i+1)])
            self.assertEqual(service.answer(question(i-1))[0],200)
        self.assertEqual(service.waiting(),[])

    def test_limit_and_expiry(self):
        for i in range(1,4):
            code,_=service.answer(dict(question(i),client='f'*64))
            self.assertEqual(code,429 if i==3 else 202)
        with patch.object(service.time,'time',return_value=10**10):
            service.tick()
        self.assertEqual(service.answer(question(1))[1]['state'],'expired')
        self.assertEqual(len(self.started),1)
        self.assertEqual(service.waiting(),[])

    def test_no_replay_after_interrupt(self):
        req=question(2)
        service.answer(req)
        self.finish()
        self.begin(req)
        service.tick()
        self.assertEqual(service.waiting(),[])
        self.assertEqual(len(self.started),2)

    def test_unavailable_and_consent(self):
        with self.assertRaises(ValueError):service.answer(dict(question(1),consent=''))
        service.answer(question(1))
        self.finish()
        service.start.side_effect=None
        service.start.return_value=(503,{})
        service.tick()
        self.assertEqual(service.answer(dict(id=question(1)['id']))[1]['ahead'],0)
        service.start.side_effect=ValueError
        service.tick()
        self.assertEqual(service.answer(question(1))[1]['state'],'review')

    def test_simultaneous_connections(self):
        import socket
        import threading
        from concurrent.futures import ThreadPoolExecutor
        path=str(service.HOME/'socket')
        sync=threading.Barrier(20)
        def exchange(i):
            with socket.socket(socket.AF_UNIX) as client:
                client.settimeout(4)
                sync.wait(4)
                client.connect(path)
                client.sendall(json.dumps(question(i)).encode())
                client.shutdown(socket.SHUT_WR)
                with client.makefile('rb') as stream:return json.load(stream)
        with service.Service(path,service.Handler) as server:
            thread=threading.Thread(target=server.serve_forever,args=(.01,),daemon=True)
            thread.start()
            try:
                with ThreadPoolExecutor(20) as pool:
                    replies=list(pool.map(exchange,range(1,21)))
            finally:
                server.shutdown()
                thread.join()
        self.assertEqual(sorted(body['ahead'] for code,body in replies if code==202),list(range(1,9)))
        self.assertEqual(sum(code==429 for code,_ in replies),12)
        self.assertEqual(len(self.started),1)
        self.assertEqual([r['id'] for r in service.waiting()],
                         [body['id'] for body in sorted((d for c,d in replies if c==202),key=lambda d:d['ahead'])])

    def test_planned_burst(self):
        self.finish()
        plan=Mock()
        plan.poll.return_value=None
        with patch.object(service,'planner',plan):
            for i in range(1,4):
                code,res=service.answer(dict(question(i),client='a'*64))
                self.assertEqual((code,res['ahead']),(202,i-1))
            self.assertEqual(service.answer(dict(question(4),client='a'*64))[0],429)
            service.tick()
            self.assertFalse(service.ACTIVE.exists())
            for i in range(1,4):
                plan.poll.return_value=20*i
                service.tick()
                self.assertEqual(service.start.call_args.args[0]['limit'],20*i)
                self.assertEqual(self.started[-1],question(i)['id'])
                self.finish()
        self.assertEqual(service.waiting(),[])

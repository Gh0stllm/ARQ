from execution.race import Race,Round,TTL
from unittest import TestCase
import hashlib
import struct
import threading
from concurrent.futures import wait

class TestRace(TestCase):
    def test_any_seat_first(self):
        for first in range(12):
            r=Round('a',[1],1,False)
            for seat in [first]+[i for i in range(12) if i!=first]:
                r.receive(seat//4,seat,b'1'*32,(7,) if seat<4 else None)
                if len(r.seats)<8:self.assertIsNone(r.ready(7))
            self.assertEqual(next(iter(r.seats)),first)
            self.assertEqual(r.ready(7),(7,))
            r.start-=TTL
            self.assertIsNone(r.ready(7))

    def test_one_host_late(self):
        release=threading.Event()
        def remote(group,wire,report):
            if group==2:release.wait(2)
            for i in range(4):
                frame=bytes([wire[0]-32])+wire[1:]
                report(group,4*group+i,hashlib.sha256(frame+struct.pack('<I',8)).digest())
        r=Race(lambda *a:(8,),remote)
        self.addCleanup(r.pool.shutdown)
        self.addCleanup(release.set)
        first=r.prepare('a',[1],1,False)
        jobs=list(r.jobs)
        wait(jobs[:1]+jobs[2:],timeout=1)
        self.assertEqual(first.ready(7),(8,))
        self.assertEqual(first.ready(8),(8,))
        self.assertIsNone(first.ready(9))
        second=r.prepare('b',[1],1,False)
        release.set()
        wait(jobs+r.jobs,timeout=1)
        self.assertEqual(second.ready(9),(8,))
        self.assertEqual(len(second.seats),12)
        self.assertIsNot(first,second)

    def test_invalid_first_or_conflicting_reply(self):
        for group,seat,digest in [(1,8,1),(2,8,0),(0,1,1),(2,9,2)]:
            r=Round('a',[1],1,False)
            for i in range(8):
                r.receive(i//4,i,bytes(32),(1,) if i<4 else None)
            r.receive(group,seat,bytes(32) if digest==1 else b'X'*32 if digest else b'')
            self.assertIsNone(r.ready(7))

    def test_commitment(self):
        r=Round('a',[1]*180,20,True)
        self.assertEqual(r.wire,bytes([84])+hashlib.sha256(r.frame).digest())
        self.assertRaises(ValueError,Round,'a',[1]*81,20,False)

    def test_remote_rebuilds_committed_prefix(self):
        from execution import warm_open,warm_successor
        from unittest.mock import patch
        import io
        import sys
        r=Round('a',[1,2,3,4],20,True)
        output=struct.pack('<20I',*range(20))
        state='active=true updated=11 prompt=1,2 tokens=3,4 limit=120'
        with patch.dict(sys.modules,{'warm_successor':warm_successor}), \
             patch.object(warm_open.subprocess,'check_output',return_value=state) as view, \
             patch.object(warm_open.socket,'socket') as sock:
            worker=sock.return_value.__enter__.return_value
            worker.makefile.return_value=io.BytesIO(output)
            self.assertEqual(warm_open.local(8,r.wire),hashlib.sha256(r.frame+output).digest())
            worker.sendall.assert_called_once_with(r.frame)
            for bad in [state.replace('3,4','4,3'),state.replace('true','false'),state.replace('11','0')]:
                view.return_value=bad
                with self.assertRaises(ValueError):warm_open.local(8,r.wire)
            worker.sendall.assert_called_once()

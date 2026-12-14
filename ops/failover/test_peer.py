"""Local boundary and framing tests. No socket, wallet or RPC required."""
import io
import random
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import peer


class Clock(unittest.TestCase):
    def test_rejoin_after_loss_of_quorum(self):
        for t in (183,184.11,184.99,185,185.21):
            chosen=peer.rejoin_slot(100,t)
            self.assertEqual(peer.after_publication(100,chosen),190)
            self.assertEqual(peer.slot_epoch(100,100,19,chosen),110)

    def test_straddling_commit_keeps_slot(self):
        for proposed in (100,100.47,101.9):
            for finished in (104.62,105.3):
                self.assertEqual(max(finished,peer.after_publication(100,proposed)),max(finished,105))
        self.assertEqual(peer.after_publication(100,114.9),115)

    def test_post_outage_publication_uses_current_slot(self):
        start,origin=1000000,501.25
        for height in range(4,25):
            for missed in (0,1,2,3,32):
                slot=5*(height-4+missed)
                for offset in (0,.08,.75,3.6,4.9999):
                    epoch=peer.slot_epoch(start,origin,height,origin+slot+offset)
                    self.assertEqual(epoch+5*(height-4)+4,start+slot+4)

    def test_rejoining_seats_share_the_same_next_boundary(self):
        # A late commit or replay must not add its own delay to the next slot.
        origin = 2140.125
        for relative in (90.001, 91.118, 92.7, 94.999):
            self.assertEqual(peer.next_boundary(origin, origin+relative), origin+95)
        self.assertEqual(peer.next_boundary(origin, origin+95), origin+100)

    def test_repeated_recovery_does_not_accumulate_clock_drift(self):
        rng = random.Random(871)
        origin = 16000.25
        starts = [origin]*4
        for _ in range(10000):
            skipped = rng.randrange(5)
            finishes = [t+skipped*5+rng.uniform(.01,4.99) for t in starts]
            starts = [peer.next_boundary(origin,t) for t in finishes]
            self.assertEqual(len(set(starts)),1)
            self.assertEqual((starts[0]-origin)%5,0)
            self.assertGreater(starts[0],max(finishes))


class Framing(unittest.TestCase):
    def test_unavailable_peers_get_short_independent_backoff(self):
        import threading
        with patch.object(peer,'allowed',return_value=True), patch.object(peer,'retry_at',{}), \
             patch.object(peer,'config',{'endpoints':[('localhost',0)]*3},create=True), \
             patch.object(peer,'locks',{i:threading.Lock() for i in (1,2)},create=True), \
             patch.object(peer,'links',{},create=True), patch.object(peer.time,'monotonic',return_value=1) as clock, \
             patch.object(peer.socket,'create_connection',side_effect=TimeoutError) as connect:
            peer.fetch(1,9,'promise')
            peer.fetch(1,9,'offer')
            peer.fetch(2,9,'promise')
            self.assertEqual(connect.call_count,2)
            clock.return_value=1.41
            peer.fetch(1,9,'promise')
            self.assertEqual(connect.call_count,3)

    def test_truncated_message(self):
        class Fragmented:
            data = io.BytesIO(b'abcdefg')
            def recv(self,n):
                return self.data.read(min(2,n))
        conn = Fragmented()
        self.assertEqual(peer.readn(conn,6), b'abcdef')
        with self.assertRaises(EOFError):
            peer.readn(conn,2)

    def test_nonmatching_body_never_published(self):
        with tempfile.TemporaryDirectory() as td:
            d=Path(td)
            body=d/'body'
            with patch.object(peer,'location',return_value=body), \
                 patch.object(peer,'me',0,create=True), \
                 patch.object(peer,'schedule',{'4':'0'*64},create=True), \
                 patch.object(peer,'others',[1,2,3],create=True), \
                 patch.object(peer,'pull',return_value=[(2,b'wrong body')]):
                self.assertFalse(peer.candidate(None,4,d))
                self.assertFalse(body.exists())
                self.assertFalse((d/'candidate.tx').exists())


if __name__ == '__main__':
    unittest.main()

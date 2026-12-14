"""No signing. Exercise slot scheduling with a local fixture and a mock commit."""
from pathlib import Path
from types import SimpleNamespace
import hashlib
import io
import os
import tempfile
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout

import peer
import scheduler as s


class Slots(unittest.TestCase):
    def setUp(self):
        self.checkpoint=dict(chain=s.CHAIN.hex(),root='11'*32,height='99')
        self.release=dict(chain=s.CHAIN.hex(),parent='11'*32,first=100,start=4000,
                         committee=s.SET.hex(),joint=True,continuous=True,bounded=True,
                         voting_threshold=8,transition_sha256=hashlib.sha256(b't').hexdigest(),
                         pins=[f'{i+1:064x}' for i in range(12)],
                         endpoints=[['127.0.0.1',7100+i] for i in range(12)])

    def test_pins(self):
        s.validate_release(self.release,self.checkpoint,b't')
        for bad in [dict(committee='00'*32),dict(parent='ff'*32),dict(first=101),
                    dict(continuous=False),dict(fresh=True),dict(joint=False),
                    dict(bounded=False),dict(voting_threshold=7),dict(pins=['00'*32]*12)]:
            with self.assertRaises(ValueError):
                s.validate_release(dict(self.release,**bad),self.checkpoint,b't')
        with self.assertRaises(ValueError):
            s.validate_release(self.release,self.checkpoint,b'other')

    def test_window(self):
        window=s.Heights(100,127)
        for invalid in ('99','128','0127','../127','0'*1000):
            self.assertNotIn(invalid,window)
        self.assertIn('100',window)
        self.assertIn('127',window)

    def test_pacing(self):
        for first in [4,100,78923]:
            for k in (0,1,8,987):
                self.assertEqual(peer.release_time(123,first,first+k,456,456+5*k+.2),
                                 123000+5000*k+4400)
                self.assertEqual(peer.release_time(123,first,first+k,456,456+5*k+10.1),
                                 123000+5000*k+14400)

    def test_maintenance(self):
        for tag in (8,10):
            self.assertRaises(ValueError,s.maintenance,None,b'\x01'+bytes(113)+bytes([tag]))
        self.assertRaises(ValueError,s.maintenance,None,b'ARQ_GH0ST_DEPOSIT_V1')
        s.maintenance(None,s.idle(100,bytes(32)))

    def test_resume(self):
        parent=self.checkpoint
        with tempfile.TemporaryDirectory() as tmp:
            cwd=os.getcwd()
            os.chdir(tmp)
            try:
                Path('genesis').mkdir()
                Path('genesis/transition.bin').write_bytes(b't')
                Path('val-0/receipts').mkdir(parents=True)
                head=parent.copy()
                def choose(w,pool,h,root,target):
                    return 0,s.idle(h,root)
                def commit(pool,h,bus,when):
                    self.assertEqual(when,4004400+5000*(h-100))
                    tx=s.digest(s.idle(h,bytes.fromhex(head['root']))).hex()
                    head.update(height=str(h),root=tx)
                    Path(f'val-0/receipts/{h}').write_text(
                        f"height={h} chain={head['chain']} root={tx} tx={tx} success=true")
                    return 'vote'
                w=SimpleNamespace(config=self.release,quorum=8,me=0,others=list(range(1,12)),
                    command=lambda *_:' '.join(f'{k}={v}' for k,v in parent.items()),
                    home=Path('val-0'),status=lambda:head.copy(),schedule=s.Heights(100,100),
                    finalize=commit,release_time=peer.release_time,after_publication=peer.after_publication)
                with patch('scheduler.choose',side_effect=choose),patch('scheduler.time.time',return_value=4000), \
                        patch('scheduler.time.monotonic',return_value=40),patch('scheduler.time.sleep'), \
                        redirect_stdout(io.StringIO()):
                    s.run(w,None,self.release,limit=2)
                    s.run(w,None,self.release,limit=1)
                self.assertEqual(w.schedule.next,103)
            finally:
                os.chdir(cwd)

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import successor_admission as api


class Route(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.body=b'ARQ_EVM_LIVE_V1'+b'example'
        self.path=self.root/'tx'
        self.path.write_bytes(self.body)
        for name in ('pending','bodies','receipts'):
            (self.root/name).mkdir()
        parent=dict(chain=api.CHAIN.hex(),height='51',root='11'*32)
        self.tx=api.digest(self.body).hex()
        self.receipt=dict(parent,height='52',root='22'*32,tx=self.tx,gas='2',success='true',
                          events='0',output='',deployed='')
        self.index=self.root/'receipts'/self.tx
        for obj,key,arg in [(api.fleet,'STATE',self.root),(api.fleet,'status',lambda _:parent),
                            (api,'preview',lambda *_:self.receipt),(api,'profile',lambda _:(12,8)),
                            (api.fleet,'check_bridge',lambda *_:None)]:
            ctx=patch.object(obj,key,arg)
            ctx.start()
            self.addCleanup(ctx.stop)
        self.parent=parent

    def test_complete(self):
        with patch.object(api,'successor_record',return_value=(self.body,self.receipt,None,None)):
            api.submit(self.path)
        self.assertTrue(self.index.exists())
        self.assertEqual((self.root/'bodies/52').read_bytes(),self.body)
        self.parent['height']='53'
        self.index.unlink()
        with patch.object(api,'successor_record',return_value=(self.body,self.receipt,None,None)),patch.object(api,'preview',side_effect=AssertionError):
            api.submit(self.path)
        self.assertTrue(self.index.exists())

    def test_no_false_commit(self):
        with patch.object(api,'successor_record',return_value=(b'other',self.receipt,None,None)),self.assertRaises(RuntimeError):
            api.submit(self.path)
        self.assertFalse(self.index.exists())

    def test_gates(self):
        with patch.object(api,'profile',return_value=(4,3)),self.assertRaises(RuntimeError):
            api.submit(self.path)
        with patch.object(api.fleet,'check_bridge',side_effect=ValueError),self.assertRaises(ValueError):
            api.submit(self.path)
        self.assertFalse((self.root/'bodies/52').exists())

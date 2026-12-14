import json
import tempfile
import unittest
from pathlib import Path

import dispatch as d


class Dispatch(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name)
        self.body = b'payment'
        self.parent = dict(height='57', root='45'*32, chain=d.CHAIN.hex())
        self.tip = dict(self.parent, height='58', root='46'*32)
        self.receipt = dict(self.tip, success='true', gas='1', tx=d.digest(self.body).hex())
        self.archive = self.home/'local'
        self.archive.write_bytes(b'ARQ_LOCAL_COMMIT_V2'+(58).to_bytes(8,'little')+
                                 bytes(8)+len(self.body).to_bytes(4,'little')+self.body+b'suffix')

    def enqueue(self,body,policy=lambda *_: None):
        d.enqueue(self.home,self.parent,58,body,dict(self.receipt,tx=d.digest(body).hex()),policy)

    def test_once(self):
        self.enqueue(self.body)
        self.enqueue(self.body)
        with self.assertRaises(ValueError):
            self.enqueue(b'other')
        self.assertEqual((self.home/'58').read_bytes(), self.body)

    def test_blocked(self):
        with self.assertRaises(ValueError):
            self.enqueue(self.body,lambda *_:d.require(False))
        self.assertFalse((self.home/'58').exists())

    def test_fetch(self):
        def choose(items):
            return d.source(self.home,58,lambda:items,lambda:b'idle',lambda x:d.require(x!=b'bad'))
        self.assertEqual(choose([(1,b'bad'),(2,b'ok')]),b'ok')
        self.assertEqual(choose([]),b'idle')
        with self.assertRaises(ValueError):
            choose([(4,b'unauthorized')])
        self.enqueue(self.body)
        self.assertEqual(choose([]),self.body)

    def test_publish(self):
        def finish(tip,receipt):
            d.publish(self.home,self.parent,58,self.body,receipt,tip,self.archive)
        for bad in [dict(root='aa'*32),dict(chain='aa'*32),dict(height='56')]:
            with self.assertRaises(ValueError):
                finish(dict(self.tip,**bad), self.receipt)
        for bad in [dict(gas='-1'),dict(tx='cc'*32),dict(success='false')]:
            with self.assertRaises(ValueError):
                finish(self.tip,dict(self.receipt,**bad))
        target = self.home/self.receipt['tx']
        self.assertFalse(target.exists())
        finish(self.tip,self.receipt)
        finish(self.tip,self.receipt)
        self.assertEqual(json.loads(target.read_bytes()),self.receipt)
        self.archive.write_bytes(self.archive.read_bytes().replace(self.body,b'another'))
        with self.assertRaises(ValueError):
            finish(self.tip,self.receipt)

"""Receipt framing tests. These synthetic archives are never accepted by Rust."""
from pathlib import Path
import hashlib
import json
import struct
import tempfile
import unittest
from unittest.mock import patch
import proof_archive as pa
import publish


class Receipts(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        state = self.state = Path(work.name)
        for name in ('val-0/receipts','val-0/blocks','blocks','archives'):
            (state/name).mkdir(parents=True)
        chain = publish.CHAIN
        parent,root,roster = '11'*32,'22'*32,'33'*32
        body = b'ARQ_EMPTY_BLOCK_V1'+bytes.fromhex(chain)+struct.pack('<Q',100)+bytes.fromhex(parent)
        tx = hashlib.sha3_256(body).hexdigest()
        header = pa.MAGIC+struct.pack('<QQI',100,0,len(body))+body
        pre = b''.join(struct.pack('<H',i)+bytes(3310) for i in range(4,12))
        prefix = (pa.DOMAIN+bytes.fromhex(chain+roster)+struct.pack('<QQ',100,0)
                  +bytes.fromhex(parent+tx+root)+struct.pack('<QB',0,1))
        votes = b''.join(prefix+bytes([i])+bytes(pa.VOTE_SIZE-203) for i in range(4,12))
        (state/'val-0/blocks/100').write_bytes(header+bytes([8])+pre+bytes([8])+votes)
        (state/'blocks/99.json').write_text(json.dumps(dict(root=parent)))
        self.path = state/'val-0/receipts/100'
        self.data = (f'chain={chain} height=100 tx={tx} root={root} gas=0 success=true '
                     'output= events=0 deployed=\n')
        self.path.write_text(self.data)
        for mod,key,value in [(pa,'ACTIVATION',(100,parent,roster)),(publish,'STATE',state),
                              (publish,'VIEW',state)]:
            change=patch.object(mod,key,value)
            change.start()
            self.addCleanup(change.stop)

    def test_catch_up_without_old_proposal_or_receipt_index(self):
        row=publish.record(100)
        self.assertEqual(row['seats'],list(range(4,12)))
        self.assertEqual((row['validator_count'],row['quorum'],row['action']),(12,8,'empty'))
        self.assertEqual((self.state/'archives/100.commit').read_bytes(),
                         (self.state/'val-0/blocks/100').read_bytes())

    def test_receipt_conflicts(self):
        for before,after in [('gas=0','gas=1'),('height=100','height=101'),('tx=','tx=ab'),
                             ('success=true','success=false'),('output=','output=0'),
                             ('root=22','root=99'),('gas=0','gas=0 gas=0')]:
            self.path.write_text(self.data.replace(before,after))
            with self.assertRaises(ValueError):
                publish.record(100)
        self.assertFalse((self.state/'archives/100.commit').exists())

    def test_wrong_epoch(self):
        with patch.object(pa,'ACTIVATION',None), self.assertRaises(ValueError):
            pa.successor_record(self.state,100,publish.CHAIN)

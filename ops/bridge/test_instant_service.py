import unittest
import instant_service as service
from unittest.mock import patch
import instant_queue as queue
from import_deposits import reference,instant_box
import tempfile
from pathlib import Path
import hashlib,json

class Jobs(unittest.TestCase):
    def test_quorum(self):
        item=dict(height=90100,tx='ff'*32)
        def packet(host,expiry):
            return dict(host=host,approvals=[dict(host=host,expiry=expiry,height=90100,id='0x'+item['tx'])])
        a,b,c=packet(0,180),packet(1,180),packet(2,240)
        for peers in [[a,a],[a,c],[a]]:
            self.assertFalse(service.groups(item,peers,20))
        self.assertEqual(len(service.groups(item,[a,b,c],20)[0]),2)
        self.assertFalse(service.groups(item,[a,b],160))
        a['approvals'][0]['host']=1
        self.assertFalse(service.groups(item,[a,b],20))
    def test_only_matching_ready_witnesses(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/('ab'*32+'.json')
            receiver=(b'ARQ-EVM-0001'+b'R'*20).hex()
            wire=reference(instant_box,receiver,'1000000000',bytes(32))
            tx=hashlib.sha3_256(wire).hexdigest()
            path.write_text(json.dumps(dict(body=wire.hex(),proof='00'*32,deposit_id=path.stem,escrow=instant_box,
                tx=tx,recipient=receiver,units='1000000000')))
            rows=[{'ready':[tx]} for _ in range(3)]
            with patch.object(queue,'broadcast',return_value=90000) as send,patch.object(queue,'save') as done:
                with self.assertRaises(ValueError):queue.credit(path,rows[:2])
                with self.assertRaises(ValueError):queue.credit(path,rows[:2]+[{'ready':[]}])
                send.assert_not_called()
                queue.credit(path,rows)
                send.assert_called_once_with(wire)
                self.assertEqual(done.call_args.args[1]['height'],90000)

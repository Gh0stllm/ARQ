"""Test the queue and receipt boundary with a stubbed offline proof verifier."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import import_deposits as pipeline


class DepositTests(unittest.TestCase):
    def test_routes(self):
        for instant in (True, False):
            with self.subTest(instant=instant), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                receipts = root/'receipts'
                receipts.mkdir()
                published = root/'results'
                published.mkdir()
                job = root/('22'*32+'.json')
                recipient = '55'*32
                amount = 77
                job.write_text(json.dumps(dict(hash='0x'+'11'*32, bundle={})))
                escrow = pipeline.instant_box if instant else pipeline.box
                fields = b'\x03'+bytes.fromhex(escrow[2:]) if instant else b'\x02'
                body = (b'ARQ_GH0ST_DEPOSIT_V1'+fields+bytes.fromhex(recipient)
                        +amount.to_bytes(16,'little')+hashlib.sha3_256(b'{}').digest())
                tx = hashlib.sha3_256(body).hexdigest()
                def stage(args, **kwargs):
                    flags = ['--instant',escrow] if instant else ['--fast']
                    self.assertEqual(args[4:],flags+[recipient,str(amount)])
                    (receipts/tx).write_text(json.dumps(dict(tx=tx,height='88',success='true')))
                def check(args, **kwargs):
                    self.assertEqual(args[4:], [escrow,'--instant'] if instant else [escrow])
                    return f'{job.stem} {recipient} {amount}'
                with patch.object(pipeline, 'published', published), patch.object(pipeline,'state',root), \
                     patch.object(pipeline.subprocess,'check_output',check), \
                     patch.object(pipeline.subprocess,'run',side_effect=stage) as submit:
                    pipeline.process(job,instant=instant)
                    pipeline.process(job,instant=instant)
                    submit.assert_called_once()
                    result=json.loads((published/job.name).read_bytes())
                    self.assertEqual((result['tx'],result['escrow']),(tx,escrow))

    def test_alias_preserved(self):
        dest = b'ARQ-EVM-0001'+bytes(range(20))
        wire = pipeline.reference(pipeline.instant_box,dest.hex(),10**9,bytes(32))
        self.assertEqual(wire,b'ARQ_GH0ST_DEPOSIT_V1'+bytes([3])+bytes.fromhex(pipeline.instant_box[2:])
                         +dest+(10**9).to_bytes(16,'little')+bytes(32))

    def test_rejections(self):
        for box, address, units in [
            (pipeline.instant_box, b'ARQ-EVM-0001'.hex()+'00'*20, 1),
            (pipeline.instant_box, b'ARQ-EVM-0001'.hex()+'41525101'+'00'*15+'fc', 1),
            (pipeline.instant_box, b'ARQ-EVM-0001'.hex()+pipeline.instant_box[2:], 1),
            (pipeline.instant_box, '11'*32, 10**10+1),
            ('0x'+'33'*20, '11'*32, 1),
            (pipeline.instant_box, '00'*32, 1),
        ]:
            self.assertRaises(ValueError,pipeline.reference,box,address,units,bytes(32))

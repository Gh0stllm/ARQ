"""Public projection framing fixtures only. Signatures are verified in the live guard."""
import hashlib,json,struct,tempfile,unittest
from unittest.mock import patch
from pathlib import Path
import publish as p
import proof_archive as pa
import qwen_execution as q

def blob(b):return struct.pack('<I',len(b))+b
class Projection(unittest.TestCase):
    def test_transition(self):
        def step(h, op):
            data=q.TAG+bytes.fromhex(p.CHAIN)+struct.pack('<Q',h)+bytes(32)+op+blob(b'ARQ_TRANSFER_BATCH_V1')
            return q.split(data,p.CHAIN,h,dict(output='00'*80))[1]
        for index in (34,44):
            with patch.object(q,'WIDTH',128):
                item=step(63044,bytes([2,index])+bytes(128))
                self.assertEqual((item['model'],item['part'],item['revision']),(q.TUNED,index-12,2))
        for op in [bytes([2,34]),bytes([5])+bytes(32)+bytes([20,20])]:
            with self.assertRaises(ValueError):step(63043,op)
        self.assertEqual(step(63044,bytes([5])+bytes(32)+bytes([20,20]))['model'],q.TUNED)
        self.assertEqual(step(63044,bytes([1])+bytes(32)+bytes([20,20]))['model'],q.MODEL)
        with self.assertRaises(ValueError):step(63044,bytes([2,45]))

    def test_records(self):
        c=bytes.fromhex(p.CHAIN)
        h=62060
        parent=bytes.fromhex('a1'*32)
        root=bytes.fromhex('e2'*32)
        roster=bytes.fromhex('f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a')
        tx=bytes(2)+c+bytes(80)+bytes([1])+bytes(48)
        pay=b'ARQ_TRANSFER_BATCH_V1'+bytes([1])+blob(tx)
        args=b'ARQ_QWEN_OPEN_1'+bytes([120,1])+struct.pack('<I',102)
        call=bytes(2)+c+bytes(80)+bytes([3])+bytes.fromhex(q.MODEL)+bytes(16)+blob(args)
        for op,kind in [(bytes([2,33])+bytes(q.SIZE-q.WIDTH*33),'archive'),
                         (bytes([0])+blob(call)+bytes([20]),'open'),
                         (bytes([1])+bytes(32)+bytes([20,20]),'continue')]:
            data=q.TAG+c+struct.pack('<Q',h)+parent+op+blob(pay)
            with tempfile.TemporaryDirectory() as d,patch.object(p,'STATE',Path(d)),patch.object(p,'VIEW',Path(d)),patch.object(p.subprocess,'check_output',return_value='ARQ'):
                path=Path(d)
                for directory in ['blocks','val-0/blocks','receipts','archives',f'rounds/{h}']:
                    (path/directory).mkdir(parents=True)
                digest=hashlib.sha3_256(data).digest()
                prefix=pa.DOMAIN+c+roster+struct.pack('<QQ',h,0)+parent+digest+root+struct.pack('<QB',5773,1)
                votes=b''.join(prefix+bytes([i])+bytes(pa.VOTE_SIZE-pa.MESSAGE_SIZE) for i in range(4))
                cert=pa.MAGIC+struct.pack('<QQ',h,0)+blob(data)+bytes([4])+bytes(4*3312)+bytes([4])+votes
                (path/f'val-0/blocks/{h}').write_bytes(cert)
                (path/f'blocks/{h-1}.json').write_text(json.dumps(dict(root=parent.hex())))
                (path/f'rounds/{h}/candidate.tx').write_bytes(data)
                (path/f'rounds/{h}/receipt.json').touch()
                receipt=dict(output='00'*80,success='true',root=root.hex(),height=h,tx=digest.hex(),gas='5773',chain=p.CHAIN)
                (path/'receipts'/digest.hex()).write_text(json.dumps(receipt))
                row=p.record(h)
                self.assertEqual(row['transaction_count'],1)
                self.assertEqual(row['qwen_execution']['kind'],kind)
                self.assertEqual(row['body_id'],digest.hex())
                self.assertEqual(pa.proof_part(path,row,'certificate.bin'),cert)
                with self.assertRaises(ValueError):q.split(data+b'0',p.CHAIN,h,receipt)
if __name__=='__main__':unittest.main()

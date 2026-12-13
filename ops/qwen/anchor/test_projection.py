"""Synthetic archive framing test. Signature checks run separately on live certificates."""
from pathlib import Path
import sys, json, unittest, tempfile, struct, hashlib
from unittest.mock import patch
import live
import merkle

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'public'))
import publish

class Projection(unittest.TestCase):
    def test_bound_body(self):
        with tempfile.TemporaryDirectory() as tmp:
            state=Path(tmp)
            view=state/'view'
            h=live.FIRST
            rd=state/'rounds'/str(h)
            for f in (rd,view/'blocks',view/'archives',view/'qwen',state/'receipts',state/'val-0/blocks'):
                f.mkdir(parents=True)
            roots=merkle.inputs()[:3]
            header,_=merkle.tree(roots)
            tx=bytes(2)+bytes.fromhex(publish.CHAIN)+bytes(80)+bytes([1])+bytes(48)
            payments=live.PAY+b'\x01'+struct.pack('<I',len(tx))+tx
            body=live.PREFIX+header+payments
            digest=hashlib.sha3_256(body).hexdigest()
            (rd/'candidate.tx').write_bytes(body)
            (rd/'qwen.json').write_text(json.dumps([x.hex() for x in roots]))
            (rd/'receipt.json').touch()
            prev='02'*32
            root='03'*32
            (view/'blocks'/f'{h-1}.json').write_text(json.dumps(dict(root=prev)))
            (state/'receipts'/digest).write_text(json.dumps(dict(tx=digest,chain=publish.CHAIN,height=str(h),
                                                gas='5773',success='true',root=root)))
            roster='f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a'
            msg=(b'ARQ_CAT5_BLOCK_V1'+bytes.fromhex(publish.CHAIN+roster)+struct.pack('<QQ',h,0)+
                 bytes.fromhex(prev+digest+root)+struct.pack('<QB',5773,1))
            cert=b'ARQ_LOCAL_COMMIT_V2'+struct.pack('<QQI',h,0,len(body))+body+b'\x04'+bytes(4*3312)+b'\x04'
            cert+=b''.join(msg+bytes([i])+bytes(34419) for i in range(4))
            (state/'val-0/blocks'/str(h)).write_bytes(cert)
            with patch.dict(sys.modules,qwen_live=live),patch.object(publish,'VIEW',view),patch.object(publish,'STATE',state),patch.object(publish.subprocess,'check_output',return_value='ARQ'):
                block=publish.record(h)
            self.assertEqual(block['body_id'],digest)
            self.assertEqual(block['transaction_count'],1)
            self.assertEqual(block['transactions'][0]['tx'],hashlib.sha3_256(tx).hexdigest())
            self.assertEqual(block['qwen']['root'],header[9:].hex())
            for key in roots:
                proof=json.loads((view/'qwen'/(key.hex()+'.json')).read_bytes())
                self.assertTrue(merkle.verify(header,key,proof['index'],list(map(bytes.fromhex,proof['siblings']))))

if __name__=='__main__':
    unittest.main()

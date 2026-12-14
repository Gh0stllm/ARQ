import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import successor_activity as activity


class Scheduled(unittest.TestCase):
    def test_plain_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for folder in ('receipts','bodies'):
                (root/folder).mkdir()
            parent=dict(chain=activity.CHAIN.hex(),height='52',root='11'*32)
            body=b'ARQ_TRANSFER_BATCH_V1'+b'example'
            tx=activity.digest(body).hex()
            row=dict(parent,height='53',root='22'*32,tx=tx,gas='2',success='true',output='')
            def preview(tool,command,db,path):
                self.assertEqual((tool,command),('arq-local-validator','preview-batch'))
                self.assertEqual(Path(path).read_bytes(),body)
                return ' '.join(k+'='+v for k,v in row.items())
            with patch.multiple(activity.fleet,STATE=root,status=lambda _:parent,run=preview), \
                 patch.object(activity,'profile',lambda _:(12,8)), \
                 patch.object(activity,'successor_record',lambda *_:(body,row,None,None)):
                activity.queue_batch(body,tx,None,None)
                self.assertEqual((root/'bodies/53').read_bytes(),body)
                self.assertTrue((root/'receipts'/tx).is_file())
                with self.assertRaises(ValueError):
                    activity.queue_batch(body,tx,None,row)

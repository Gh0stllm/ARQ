import unittest, tempfile, hashlib
from unittest.mock import patch
from pathlib import Path
import ai_activity as a
import sys

class Activity(unittest.TestCase):
    def test_receipt(self):
        for model in a.MODELS:
            start,local=a.make(model)
            self.assertNotIn('nonce',local)
            self.assertNotEqual(local,a.make(model)[1])
            event,client=a.make(model,'  Sample reply 😎\n')
            self.assertEqual(a.commitment(event),client['id'])
            self.assertEqual(hashlib.sha256(b'ARQ_REPLY_V1\0'+bytes.fromhex(client['nonce'])+'Sample reply 😎'.encode()).hexdigest(),event['value'])
            self.assertNotIn('Sample',str(event))
            self.assertNotEqual(a.commitment(dict(event,phase='prompt')),client['id'])
            with self.assertRaises(ValueError):a.commitment(dict(event,text='x'))

    def test_spool(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(a,'META',Path(folder)),patch.dict(sys.modules,qwen_live=self):
            event,client=a.make('phi','test')
            a.store(event)
            self.assertEqual(self.key,client['id'])
            self.assertEqual(a.lookup(self.key),dict(event,id=self.key))
            (a.META/self.key).write_text('corrupt')
            self.assertIsNone(a.lookup(self.key))
    def enqueue(self,key):self.key=key

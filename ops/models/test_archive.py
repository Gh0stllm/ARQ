"""Run with PYTHONPATH=ops/public:ops/models:ops/failover."""
import hashlib
import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

import ingress
import manifest
import model_archive as ar
import upload
import weight_codec as codec


class Stream(io.BytesIO):
    sendall = io.BytesIO.write


class TestArchive(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = d = Path(temp.name)
        data = (b'abc12345'*(ar.WIDTH//4))+bytes(97)
        file = d/'gemma.gguf'
        file.write_bytes(data)
        sha = hashlib.sha256(data).hexdigest()
        tree = manifest.tree(file,sha,len(data))
        pins = (('gemma',len(data),sha,tree[-1][0].hex()),)
        for module,fields in [(ar,dict(IMAGES=pins)),(codec,dict(CACHE=d)),
                              (upload,dict(IMAGES=pins,CACHE=d,CONFIG=d,ENABLE=d/'upload'))]:
            ctx=patch.multiple(module,**fields)
            ctx.start()
            self.addCleanup(ctx.stop)
        upload.build()
        self.state=dict(height=str(ar.FIRST-1),updated='11',active='false',gemma_parts='0')
        self.header=ar.TAG+bytes.fromhex(ar.CHAIN)+struct.pack('<Q',ar.FIRST)+bytes(32)
        self.payment=b'ARQ_TRANSFER_BATCH_V1'+b'x'*900
        self.policy=d/'upload'
        self.policy.write_text(json.dumps(dict(gemma=3,phi=0)))

    def make(self):
        return upload.attach(self.header,self.state,self.payment)

    def test_all_parts(self):
        for i in range(3):
            self.state['gemma_parts']=str(i)
            raw,_=self.make()
            payment,info=ar.decode(raw,ar.FIRST)
            self.assertEqual(payment,self.payment)
            self.assertEqual(info['part'],i)
            self.assertEqual(info['size'],97 if i==2 else ar.WIDTH)
            for n in (0,47,87,88,89,91,91+info['size'],len(raw)-len(payment)-1):
                bad=raw[:n]+bytes([raw[n]^1])+raw[n+1:]
                with self.assertRaises(ValueError): ar.decode(bad,ar.FIRST)
        self.state['gemma_parts']='3'
        self.assertIsNone(self.make())

    def test_stop(self):
        self.state['active']='true'
        self.assertIsNone(self.make())
        self.state['active']='false'
        self.policy.unlink()
        self.assertIsNone(self.make())

    def test_transport(self):
        raw,_=self.make()
        for kind,prefix in [('body',b''),('accepted',b''),('offer',bytes(36)),
                            ('archive',b'ARQ_LOCAL_COMMIT_V2'+bytes(20))]:
            frame=prefix+raw
            stream=Stream()
            ingress.send_payload(stream,kind,frame)
            compact=stream.getvalue()
            self.assertEqual(compact[0],2)
            self.assertLess(len(compact),2048)
            self.assertEqual(ingress.receive_payload(Stream(compact),kind,Stream.read),frame)
            with self.assertRaises(ValueError):
                ingress.receive_payload(Stream(compact[:-1]+b'z'),kind,Stream.read)
        with (self.folder/'gemma.gguf').open('r+b') as file:
            file.write(b'z')
        with self.assertRaises(ValueError):
            ingress.receive_payload(Stream(compact),'archive',Stream.read)
        self.assertIsNone(codec.encode('body',raw))

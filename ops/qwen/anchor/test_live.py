import json
import os
import time
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import live
import merkle

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'public'))
import publish
import rpc


class MainnetQueue(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.state=Path(self.temp.name)
        self.queue=self.state/'spool'
        self.queue.mkdir()
        for obj,attr,value in [(live,'QUEUE',self.queue),(rpc,'VIEW',self.state),(publish,'VIEW',self.state),
                               (publish,'STATE',self.state)]:
            p=patch.object(obj,attr,value)
            p.start()
            self.addCleanup(p.stop)
        self.body=live.PAY+b'\x01'+bytes(150)
        self.root='01'*32
        self.h=live.FIRST
        self.folder=self.state/'rounds'/str(self.h)
        self.folder.mkdir(parents=True)
        (self.state/'head.json').write_text(json.dumps(dict(height=self.h-1)))

    def test_spool(self):
        live.enqueue(self.root)
        live.enqueue(self.root)
        self.assertEqual(live.select(self.state,self.h,self.body),(self.body,[]))
        (self.state/'qwen-enabled').touch()
        for h,body in [(self.h-1,self.body),(self.h,self.body+bytes(60000)),(self.h,b'ARQ_EVM_LIVE_V1')]:
            self.assertEqual(live.select(self.state,h,body),(body,[]))
        for i in range(2,35):
            live.enqueue(f'{i:064x}')
        (self.queue/('ac'*32)).symlink_to(self.state/'head.json')
        blob,roots=live.select(self.state,self.h,self.body)
        self.assertEqual(len(roots),32)
        self.assertNotIn('ac'*32,roots)
        self.assertEqual(len(blob)-len(self.body),55)
        original,summary=live.unpack(blob,self.h)
        self.assertEqual(original,self.body)
        (self.folder/'candidate.tx').write_bytes(blob)
        publish.announce.last=None
        publish.announce()
        self.assertEqual(json.loads((self.state/'pending-ai.json').read_bytes())['kind'],'qwen')
        (self.folder/'qwen.json').write_text(json.dumps(roots[::-1]))
        with self.assertRaises(ValueError):
            live.paths(self.folder,summary)
        (self.folder/'qwen.json').write_text(json.dumps(roots))
        for name,proof in live.paths(self.folder,summary).items():
            self.assertTrue(merkle.verify(blob[14:55],bytes.fromhex(name),proof['index'],
                                          list(map(bytes.fromhex,proof['siblings']))))
        live.acknowledge(self.state,self.folder)
        live.acknowledge(self.state,self.folder)
        self.assertEqual(len(live.select(self.state,self.h+1,self.body)[1]),2)

    def test_gpt(self):
        publish.announce.last=None
        data=bytes(114)+b'\x03'+bytes.fromhex('1af239e8d29debfaccd4acf09cfb252a8c0625714ff4ed3557bed1bd63ae1a35')+bytes(20)
        (self.folder/'candidate.tx').write_bytes(data+b'ARQ_GPT2_RUN_V1')
        publish.announce()
        self.assertEqual(json.loads((self.state/'pending-ai.json').read_bytes())['kind'],'gpt2')

    def test_delayed_vote(self):
        self.test_gpt()
        candidate=self.folder/'candidate.tx'
        hint=self.state/'pending-ai.json'
        hint.unlink()
        old=time.time()-90
        os.utime(candidate,(old,old))
        publish.announce()
        self.assertFalse(hint.exists())
        marker=self.folder/'started-2'
        marker.touch()
        publish.announce()
        event=json.loads(hint.read_bytes())
        self.assertEqual((event['kind'],event['height']),('gpt2',self.h))
        self.assertAlmostEqual(event['expires'],marker.stat().st_mtime+7)
        hint.unlink()
        os.utime(marker,(old,old))
        publish.announce()
        self.assertFalse(hint.exists())
        self.assertAlmostEqual(candidate.stat().st_mtime,old,places=4)

    def test_published_only(self):
        (self.state/'qwen').mkdir()
        (self.state/'blocks').mkdir()
        def get(name):
            codes=[]
            rpc.application(dict(REQUEST_METHOD='GET',PATH_INFO='/v1/qwen/'+name),
                            lambda code,headers:codes.append(code))
            return int(codes[0].split()[0])
        self.assertEqual(get(self.root),404)
        proof=dict(receipt=self.root,height=self.h,index=0,root='ab'*32,body_id='42'*32)
        for key in (self.root,'latest'):
            (self.state/'qwen'/(key+'.json')).write_text(json.dumps(proof))
        self.assertEqual(get(self.root),404)
        b=dict(body_id=proof['body_id'],qwen=dict(root=proof['root'],receipts=[self.root]))
        (self.state/'blocks'/f'{self.h}.json').write_text(json.dumps(b))
        (self.state/'head.json').write_text(json.dumps(dict(height=self.h)))
        self.assertEqual(get(self.root),200)
        self.assertEqual(get('latest'),200)


if __name__=='__main__':
    unittest.main()

import json
import subprocess
import threading
import time
import unittest
from pathlib import Path
import sealed_chat as api

ROOT = Path(__file__).resolve().parents[2]
api.HELPER = str(ROOT / 'target/release/examples/sealed_chat')


class ChatTests(unittest.TestCase):
    def setUp(self):
        self.slot = threading.Lock()
        self.seen = []

    def tearDown(self):
        for key in list(api._tickets):
            api._expire(key)

    def request(self, data, model='qwen'):
        def generate(text):
            self.seen.append(text)
            return 'answer ✓'
        return api.handle('/api/sealed', data, model, self.slot, generate)

    def key(self, model='qwen'):
        status, ticket = api.handle('/api/sealed-key', {}, model, None, None)
        self.assertEqual(status, 200)
        return ticket

    def exchange(self, model='qwen', server=None, change=None):
        with subprocess.Popen(['node','--input-type=module','-e',"""
          import {seal} from './sites/sealed/crypto.mjs'
          import {createInterface} from 'node:readline'
          import assert from 'node:assert/strict'
          const lines=createInterface({input:process.stdin})[Symbol.asyncIterator]()
          const read=async()=>JSON.parse((await lines.next()).value)
          const {ticket,model}=await read()
          const session=seal(model,ticket,'test π')
          console.log(JSON.stringify(session.body))
          const r=await read()
          if(r.bad) assert.throws(()=>session.open(r))
          else assert.equal(session.open(r),'answer ✓')
          assert.throws(()=>session.open(r))
          process.exit(0)
        """],cwd=ROOT,text=True,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as p:
            def send(obj):
                p.stdin.write(json.dumps(obj)+'\n')
                p.stdin.flush()
            send(dict(ticket=self.key(server or model), model=model))
            body=json.loads(p.stdout.readline())
            self.assertNotIn('test π',str(body))
            if change=='request':
                body['box']=body['box'][:-1]+('A' if body['box'][-1]!='A' else 'B')
            status,reply=self.request(body,server or model)
            if change=='reply':
                reply['box']=('B' if reply['box'][0]=='A' else 'A')+reply['box'][1:]
            send(dict(reply,bad=status!=200 or change=='reply'))
            self.assertEqual(p.wait(timeout=5),0)
            self.assertEqual(self.request(body)[0],410)
            return status

    def test_models(self):
        for model in ['gemma','phi','qwen']:
            self.assertEqual(self.exchange(model),200)
        self.assertEqual(self.seen,['test π']*3)

    def test_corruption(self):
        self.assertEqual(self.exchange(change='request'),400)
        self.assertEqual(self.exchange(server='phi'),400)
        self.assertEqual(self.seen,[])
        self.assertEqual(self.exchange(change='reply'),200)

    def test_limits(self):
        with self.slot:
            self.assertEqual(self.exchange(),429)
        self.assertEqual(self.request({'prompt':'hello'})[0],400)
        for _ in range(api.LIMIT):
            self.key()
        self.assertEqual(api.handle('/api/sealed-key',{},'phi',None,None)[0],429)
        self.assertEqual(self.seen,[])

    def test_expiry(self):
        old=api.TTL
        try:
            api.TTL=0.05
            key=self.key()
            time.sleep(.25)
            self.assertEqual(self.request(dict(id=key['id'],box='A'*7576))[0],410)
            self.assertFalse(api._tickets)
        finally:
            api.TTL=old


if __name__=='__main__':
    unittest.main()

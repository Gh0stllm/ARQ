import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import participation as p
import rpc
from proof_archive import DOMAIN, MAGIC


class Observation(unittest.TestCase):
    def setUp(self):
        h=79125
        _,_,roster,self.parent=p.profile(h)
        self.msg=(bytes.fromhex(p.CHAIN+roster)+struct.pack('<QQ',h,0)+bytes.fromhex(self.parent)
                  +p.sha3_256(b'x').digest()+bytes.fromhex('55'*32)+struct.pack('<QB',1,1))
        self.votes=[DOMAIN+self.msg+bytes([i])+bytes(p.VOTE_SIZE-203) for i in range(12)]
        self.cert=(MAGIC+struct.pack('<QQI',h,0,1)+b'x'+bytes([8])
                   +b''.join(struct.pack('<H',i)+bytes(3310) for i in range(8))
                   +bytes([8])+b''.join(self.votes[:8]))
        self.row=dict(chain=p.CHAIN,roster=roster,height=h,quorum=8,validator_count=12,success=True,
                      fee='1',root='55'*32,archive_sha256=p.sha256(self.cert).hexdigest(),seats=list(range(8)))

    def observe(self, extras):
        def check(msg,votes):
            return msg==self.msg and all(self.votes[i]==v for i,v in votes.items())
        return p.observe(self.row,self.parent,self.cert,lambda h,missing:extras,check)[0]

    def test_separate_sets(self):
        result=self.observe(enumerate(self.votes))
        self.assertEqual(result['voted'],list(range(12)))
        self.assertEqual(result['certificate'],list(range(8)))

    def test_skip_missing_duplicate_invalid_and_wrong_seat(self):
        bad=self.votes[8][:-1]+b'x'
        result=self.observe([(8,bad),(9,self.votes[8]),(10,None),(10,b'x'),(11,self.votes[11])]*2)
        self.assertEqual(result['voted'],list(range(8))+[11])

    def test_wrong_block_or_untrusted_certificate(self):
        for key,value in [('root','22'*32),('height',79124),('chain','44'*32),('roster','55'*32),
                          ('archive_sha256','66'*32),('seats',[1,2,3]),('fee','5')]:
            with patch.dict(self.row,{key:value}),self.assertRaises(ValueError):
                self.observe([])

    def test_rpc(self):
        def call(path,method='GET'):
            status=[]
            reply=b''.join(rpc.application(dict(PATH_INFO='/v1/participation'+path,REQUEST_METHOD=method),
                                      lambda s,h:status.append(int(s[:3]))))
            return status[0],reply
        with tempfile.TemporaryDirectory() as tmp,patch.object(rpc,'PARTICIPATION',Path(tmp)):
            self.assertEqual(call('')[0],404)
            (Path(tmp)/'latest.json').write_text(json.dumps(dict(chain=p.CHAIN,blocks=[self.observe([])])))
            self.assertEqual(call('')[0],200)
            (Path(tmp)/'79125-11.vote').write_bytes(self.votes[11])
            self.assertEqual(call('/79125/11.vote'),(200,self.votes[11]))
            for path in ['/79125/12.vote','/../11.vote','/79125/011.vote','/79125/10.vote','/79125/11Xvote']:
                self.assertEqual(call(path)[0],404)
            self.assertEqual(call('','POST')[0],404)

import io, json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import evm_rpc as evm

class Gateway(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.view=Path(tmp.name)
        self.root="12"*32
        self.addr="0x"+"ab"*20
        self.tid="0x"+"34"*32
        (self.view/"head.json").write_text(json.dumps(dict(height=54000,root=self.root)))
        (self.view/"evm").mkdir()
        (self.view/"blocks").mkdir()
        self.submitted=[]

    def call(self,method,p):
        data=json.dumps(dict(method=method,params=p,jsonrpc="2.0",id=1)).encode()
        return evm.respond({"CONTENT_LENGTH":len(data),"wsgi.input":io.BytesIO(data)},self.view,self.submitted.append)

    def test_reads(self):
        with patch.object(evm.subprocess,"check_output",return_value=json.dumps(
                dict(root="0x"+self.root,height=54000,accounts={self.addr:dict(balance=str(10**18),nonce=4)},
                     policies={self.addr:"key"}))):
            self.assertEqual(self.call("eth_getBalance",[self.addr,"latest"])["result"],hex(10**18))
            self.assertEqual(self.call("eth_getTransactionCount",[self.addr,"pending"])["result"],"0x4")
            self.assertEqual(self.call("arq_accountPolicy",[self.addr])["result"],"protected")
            self.assertIn("error",self.call("eth_getBalance",[self.addr,"0x0"]))

    def test_no_signing(self):
        for method,p in [("eth_sendTransaction",[{}]),("admin_nodeInfo",[]),
                         ("eth_getTransactionReceipt",["../head"]),("eth_sendRawTransaction",["0x01"]),
                         ("arq_sendProtectedTransaction",["0x02","0xff"]),
                         ("eth_sendRawTransaction",["0x02"+"00"*60000])]:
            self.assertIn("error",self.call(method,p))
        self.assertFalse(self.submitted)

    def test_typed_return_is_separate_and_unbatched(self):
        raw = b"\x7e"+bytes(8)+b"ARQ1"+bytes(7322-13)
        args=["0x"+raw.hex()]
        self.assertEqual(evm.body(args, False, True), evm.TAG+len(raw).to_bytes(4,"little")+raw)
        self.assertIn("error",self.call("eth_sendRawTransaction",args))
        self.assertIn("error",self.call("arq_sendReturn",[args[0]+"00"]))
        data=json.dumps([dict(method="arq_sendReturn",params=args,jsonrpc="2.0",id=1)]).encode()
        r=evm.respond({"CONTENT_LENGTH":len(data),"wsgi.input":io.BytesIO(data)},self.view,self.submitted.append)
        self.assertIn("error",r[0])
        self.assertFalse(self.submitted)

    def test_index(self):
        row=dict(root=self.root,height=54000,evm=dict(transactionHash=self.tid,
                 transaction=dict(hash=self.tid),logs=[],gasUsed="0x5208",status="0x1"))
        for path in ["evm/"+self.tid[2:]+".json","blocks/54000.json","blocks/53999.json"]:
            (self.view/path).write_text(json.dumps(row))
        r=self.call("eth_getTransactionReceipt",[self.tid])["result"]
        self.assertEqual(r["blockNumber"],hex(54000))
        self.assertEqual(r["blockHash"],"0x"+self.root)
        self.assertNotIn("transaction",r)
        b=self.call("eth_getBlockByNumber",["latest",True])["result"]
        self.assertEqual(b["transactions"][0]["hash"],self.tid)
        self.assertEqual(b["gasUsed"],r["gasUsed"])
        self.assertEqual(self.call("eth_getLogs",[{}])["result"],[])
        self.assertIsNone(self.call("eth_getTransactionReceipt",["0x"+self.root])["result"])

if __name__=="__main__":unittest.main()

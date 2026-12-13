"""Run with PYTHONPATH=ops/public:ops/contabo. Never submit to an external service."""
import io
import json
import socket
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import admit
import evm_rpc

class AdmissionTest(unittest.TestCase):
    def test_rejection_is_specific_and_redacted(self):
        def rejected(wire):
            a,b = socket.socketpair()
            with a,b:
                a.sendall(struct.pack("!I",len(wire))+wire)
                status,body=admit.handle(b)
                return {"status":status,"body":body}
        with tempfile.TemporaryDirectory() as tmp,patch.object(admit,'STATE',Path(tmp)):
            (Path(tmp)/"head.json").write_text('{"height":42}')
            for reason,expected in [('wrong return gas','136968'),('lack of funds','Balance'),
                                    ('wrong owner or nonce','nonce'),('unexpected','unavailable')]:
                raw=json.dumps(dict(jsonrpc='2.0',method='eth_sendRawTransaction',id=1,params=['0xc0'])).encode()
                with patch.object(admit,'submit',side_effect=RuntimeError('private-path '+reason)):
                    result=evm_rpc.respond({'CONTENT_LENGTH':len(raw),'wsgi.input':io.BytesIO(raw)},Path(tmp),rejected)
                    self.assertNotIn('private-path',str(result))
                    self.assertIn(expected,result['error']['message'])

if __name__=='__main__':
    unittest.main()

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import bridge_maintenance
import fleet
import evm_rpc

class Maintenance(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.view=Path(temp.name)
        self.lock=self.view/'submit.lock'
        self.lock.touch()
        self.marker=self.view/'marker'
        for module in (fleet,evm_rpc):
            p=patch.object(module,'BRIDGE_PAUSE',self.marker)
            p.start()
            self.addCleanup(p.stop)
    def change(self,action):
        return bridge_maintenance.change(action,self.lock,self.marker)
    def test_pause(self):
        self.assertTrue(self.change('pause'))
        self.assertTrue(self.change('pause'))
        native=lambda n: b'\x01'+bytes(113)+bytes([n])+bytes(3366)
        for tag in (8,10):
            self.assertRaisesRegex(ValueError,'maintenance',fleet.check_bridge,native(tag),{})
        for tag in (1,9):
            fleet.check_bridge(native(tag),{})
        fleet.check_bridge(native(10),{},True)
        for body in [b'ARQ_GH0ST_DEPOSIT_V1',b'ARQ_EMPTY_BLOCK_V1',b'ARQ_QWEN_STEP_2',b'ARQ_TRANSFER_BATCH_V1']:
            fleet.check_bridge(body,{})
        output=lambda to:dict(output=json.dumps({'to':to}).encode().hex())
        for mode in (b'\x7e',b'\x02',b'\xf8'):
            data=evm_rpc.TAG+mode
            for receipt in [output(fleet.RETURN_GATEWAY),{},dict(output='ff')]:
                self.assertRaises(ValueError,fleet.check_bridge,data,receipt)
            fleet.check_bridge(data,output(None))
            fleet.check_bridge(data,output('0x'+'55'*20))
        self.assertFalse(self.change('resume'))
        fleet.check_bridge(native(10),{})
    def test_existing_return_drains(self):
        self.change('pause')
        burn='aa'*3481
        with patch.object(fleet,'run',return_value=json.dumps(dict(pendingReturn=burn))),patch.object(fleet,'propose') as p:
            self.assertTrue(fleet.produce_return())
            self.assertTrue(p.call_args.kwargs['draining'])
            self.assertEqual(p.call_args.args[0].hex(),burn)
    def test_rpc(self):
        self.change('pause')
        (self.view/'head.json').write_text(json.dumps(dict(height=3,root='aa')))
        def submit(_):
            raise AssertionError('unexpected submission')
        state=dict(height=3,root='0xaa',pendingReturn=None,typedReturn=True,returnV1=True)
        with patch.object(evm_rpc.subprocess,'check_output',return_value=json.dumps(state)):
            config=evm_rpc.dispatch('arq_bridgeConfig',[],self.view,submit)
            self.assertEqual(config,dict(busy=True,typedReturn=False,returnV1=False,bridgePaused=True))
            self.assertRaisesRegex(ValueError,'maintenance',evm_rpc.dispatch,'arq_sendReturn',[],self.view,submit)
            self.assertEqual(evm_rpc.dispatch('eth_blockNumber',[],self.view,submit),'0x3')
            self.change('resume')
            self.assertTrue(evm_rpc.dispatch('arq_bridgeConfig',[],self.view,submit)['typedReturn'])
    def test_unknown_file_stays_closed(self):
        self.marker.write_text('different maintenance')
        self.assertTrue(evm_rpc.bridge_paused())
        self.assertRaises(ValueError,self.change,'resume')
        self.assertTrue(self.marker.exists())

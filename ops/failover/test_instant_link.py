import unittest
from unittest.mock import patch
import instant_link as link

class InstantPolicy(unittest.TestCase):
    def test_blocked(self):
        with patch.object(link,'enabled',return_value=False):
            for body,to in [(link.PREFIX+bytes(80),None),(bytes([1])+bytes(113)+bytes([10]),None),(b'ARQ_EVM_LIVE_V1',link.GATE)]:
                with self.assertRaises(ValueError):link.policy(body,to)
            link.policy(b'ARQ_EVM_LIVE_V1','0x'+'aa'*20)
    def test_bound(self):
        with patch.object(link,'enabled',return_value=True):
            link.policy(link.PREFIX+bytes(80))
            link.policy(b'ARQ_EVM_LIVE_V1',link.GATE)
            body=bytearray(3481)
            body[0]=1
            body[34:46]=b'ARQ-EVM-0001'
            body[46:66]=body[135:155]=b'A'*20
            body[114]=10
            body[115:135]=link.BOX
            body[155:171]=(10**13).to_bytes(16,'little')
            link.policy(bytes(body))
            for i in (155,135,115):
                invalid=body.copy()
                invalid[i]+=1
                with self.assertRaises(ValueError):link.policy(bytes(invalid))
            for raw in (link.DEPOSIT+bytes(81),link.PREFIX+bytes(79),link.PREFIX+bytes(81)):
                with self.assertRaises(ValueError):link.policy(raw)

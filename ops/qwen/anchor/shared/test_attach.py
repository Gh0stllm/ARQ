from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from attach import EXTRA, EVM, LARGE, SMALL, attach
from merkle import tree


class Attachment(unittest.TestCase):
    def setUp(self):
        self.payload = tree([bytes(32)])[0]

    def test_payments_have_priority(self):
        for tag,limit in [(SMALL,60000),(LARGE,36000000),(EVM+b'[{',36000000)]:
            raw = tag+bytes(limit-EXTRA-len(tag))
            framed = attach(raw,self.payload)
            self.assertEqual(len(framed),limit)
            self.assertTrue(framed.endswith(raw))
            self.assertEqual(framed[EXTRA-41:EXTRA],self.payload)
            self.assertIs(attach(framed,self.payload),framed)
            large = raw+b'!'
            self.assertIs(attach(large,self.payload),large)

    def test_unavailable(self):
        for bad in [None,'pending',b'',self.payload[1:],self.payload+b'0',
                    b'wrong'+self.payload[5:],self.payload[:5]+bytes(4)+self.payload[9:],
                    self.payload[:9]+bytes(32)]:
            self.assertIs(attach(SMALL,bad),SMALL)
        for body in [b'',b'ARQ_EMPTY_BLOCK_V1',EVM+b'[]',b'ARQ_QWEN_PAY_1']:
            self.assertIs(attach(body,self.payload),body)


if __name__ == '__main__':
    unittest.main()

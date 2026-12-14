"""Guard projections use the locally authenticated epoch and exact signer list."""
import unittest
from unittest.mock import patch
import guard
from execution.guard_health import healthy, SUCCESSOR
import proof_archive


class Epoch(unittest.TestCase):
    def health(self):
        source=dict(height=100,root='aa'*32,archive_sha256='bb'*32,
                    transaction_count=0,votes=8,seats=list(range(4,12)))
        return dict(height=100,block=guard.public_block((source,0)))

    def test_boundary(self):
        self.assertFalse(healthy(self.health()))
        with patch.object(proof_archive,'ACTIVATION',(100,'11'*32,SUCCESSOR)):
            self.assertTrue(healthy(self.health()))
            for field,bad in [('height',99),('validator_count',4),('votes',7),
                              ('roster','00'*32),('signers',[4]*8),
                              ('signers',list(range(5,13))),('signers',list(range(7)))]:
                record=self.health()
                record['block'][field]=bad
                self.assertFalse(healthy(record))

    def test_existing(self):
        record=self.health()
        record['block'].update(votes=4,signers=list(range(4)))
        self.assertTrue(healthy(record))
        record['block'].update(signers=[0,1,2])
        self.assertFalse(healthy(record))

"""Race the registry independently of the cryptographic tests in the fleet."""
import concurrent.futures
import tempfile
import unittest
from pathlib import Path
import sqlite3
import gateway


class StorageOnly(gateway.Registry):
    def check(self, body, credential=None):
        return dict(candidate=body.hex(),operator=(credential or b'')[:32].hex())


class RegistryTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.reg=StorageOnly(Path(tmp.name)/'queue.db','unused','.')
        self.token=b'x'*32+(5).to_bytes(8,'little')
        self.a,self.b=[self.reg.submit(bytes([i])*32)[0] for i in [1,2]]

    def test_raced_approvals(self):
        def approve(candidate):
            try:
                self.reg.approve(candidate,self.token)
                return True
            except sqlite3.IntegrityError:
                return False
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            self.assertEqual(sum(pool.map(approve,[self.a,self.b])),1)
        chosen=self.reg.select(5)[0]
        self.assertEqual(self.reg.select(5)[0],chosen)
        self.assertIsNone(self.reg.select(9))
        self.reg.finish(5,chosen,True)
        other=self.b if chosen==self.a else self.a
        self.assertFalse(approve(other))
        self.assertEqual(self.reg.status(chosen)['status'],'active')

    def test_expiry_and_failure(self):
        self.reg.approve(self.a,self.token)
        self.assertIsNone(self.reg.select(69))
        self.assertEqual(self.reg.status(self.a)['status'],'expired')
        self.reg.approve(self.b,b'x'*32+(69).to_bytes(8,'little'))
        self.assertEqual(self.reg.select(69)[0],self.b)
        self.reg.finish(69,self.b,False)
        self.assertIsNone(self.reg.select(69))
        self.assertEqual(self.reg.status(self.b)['status'],'skipped')

    def test_no_unverified_selection(self):
        self.assertIsNone(self.reg.select(5))
        self.assertRaises(ValueError,self.reg.select,6)
        self.assertIsNone(self.reg.status('unknown'))


if __name__=='__main__':
    unittest.main()

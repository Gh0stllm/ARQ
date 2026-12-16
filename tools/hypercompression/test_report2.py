import hashlib
import json
import struct
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

import bundle2
import report2
import tree2


class Evidence(unittest.TestCase):
    def test_sample(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(bundle2,'SAMPLES',(1,5,9)):
            folder = Path(tmp)
            commits = {i:b'ARQ_LOCAL_COMMIT_V2'+struct.pack('<Q',i)+bytes(55) for i in range(1,10)}
            root,index,levels = tree2.build([tree2.leaf(h,v) for h,v in commits.items()])
            (folder/'history.ahp2m').write_bytes(index)
            for h in bundle2.SAMPLES:
                (folder/f'{h}.commit').write_bytes(commits[h])
                (folder/f'{h}.proof').write_bytes(tree2.opening(levels,h))
            packed = bundle2.build(folder)
            bundle2.check(packed,root)
            for offset in (0,12,105,-1,-99):
                corrupt = bytearray(packed)
                corrupt[offset] ^= 1
                with self.assertRaises(ValueError):
                    bundle2.check(bytes(corrupt),root)
            for corrupt in (packed+b'x',packed[:-1]):
                with self.assertRaises(ValueError):
                    bundle2.check(corrupt,root)
            with self.assertRaises(ValueError):
                bundle2.check(packed,bytes(96))

    def test_crosscheck(self):
        report = dict(first=1,last=155,root='01'*96,audit='test',votes=608,
                      published_checksums=1,raw=30000000,packed=28000000,index_bytes=1968)
        audit = dict(first=1,last=155,counts={'ok':152,'legacy':3},errors=[],
                     paired_votes=608,audit='test')
        self.assertEqual(len(report2.compare(report,audit)['checkpoint_data_hex']),150)
        for tweak in [dict(audit='different'),dict(paired_votes=607),dict(errors=[1]),
                      dict(last=154),dict(counts={'ok':151,'legacy':3})]:
            with self.assertRaises(ValueError):
                report2.compare(report,dict(audit,**tweak))


if __name__=='__main__':
    unittest.main()

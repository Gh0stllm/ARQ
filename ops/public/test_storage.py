"""Round-trip a Category 5 certificate and exercise sharing against isolated files."""
import hashlib
import json
import os
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import unittest

from compact import compact_height
from proof_archive import DOMAIN, MAGIC, MESSAGE_SIZE, VOTE_SIZE, proof_part, unpack
from publish import put_archive


class StorageTest(unittest.TestCase):
    def test_pack_and_share(self):
        with TemporaryDirectory() as tmp:
            view = Path(tmp)/"view"
            state = Path(tmp)/"state"
            (view/"archives").mkdir(parents=True)
            (view/"blocks").mkdir()
            paths = [state/f"val-{i}/blocks/5" for i in range(4)]
            body = b"body"
            votes = {i: DOMAIN + bytes(MESSAGE_SIZE-len(DOMAIN)-1) + bytes([i])
                       + bytes([i+1])*(VOTE_SIZE-MESSAGE_SIZE) for i in (0,1,3)}
            cert = (MAGIC + struct.pack("<QQI",5,0,len(body)) + body + bytes([3]) +
                    bytes(3312*3) + bytes([3]) + b"".join(votes.values()))
            for p in paths:
                p.parent.mkdir(parents=True)
                p.write_bytes(cert)
            archive = view/"archives/5.commit"
            put_archive(archive, cert)
            info = {"height":5,"tx":None,"body_id":"00"*32,"archive_sha256":hashlib.sha256(cert).hexdigest()}
            index = view/"blocks/5.json"
            index.write_text(json.dumps(info))
            # A different seat archive must survive compaction byte-for-byte.
            paths[1].write_bytes(cert+b"extra")
            compact_height(state,view,5)
            self.assertEqual(paths[1].read_bytes(),cert+b"extra")
            paths[1].write_bytes(cert)
            for _ in range(2):
                compact_height(state,view,5)
                self.assertTrue(paths[0].samefile(archive))
                self.assertTrue(paths[1].samefile(archive))
                self.assertTrue(paths[2].samefile(paths[3]))
                self.assertFalse(paths[2].samefile(archive))
                self.assertTrue(all(p.read_bytes()==cert for p in paths))
            self.assertEqual(proof_part(view,info,"receipt.json"),index.read_bytes())
            self.assertEqual(proof_part(view,info,"envelope.bin"),body)
            for seat,signed in votes.items():
                self.assertEqual(proof_part(view,info,f"{seat}.vote"),signed)
            with self.assertRaises(FileNotFoundError):
                proof_part(view,info,"2.vote")
            with self.assertRaises(ValueError):
                unpack(cert[:-1],5)
            with self.assertRaises(ValueError):
                unpack(cert,6)
            # An atomic rewrite of one validator's archive leaves every peer intact.
            replacement = paths[0].with_suffix(".pending")
            replacement.write_bytes(b"different")
            os.replace(replacement, paths[0])
            self.assertTrue(all(p.read_bytes()==cert for p in paths[1:]))
            with self.assertRaises(ValueError):
                compact_height(state,view,5)

if __name__ == "__main__":
    unittest.main()

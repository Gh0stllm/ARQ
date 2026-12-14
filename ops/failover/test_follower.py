import io
import unittest
from unittest.mock import patch

import follower


class Response(io.BytesIO):
    status = 200

    def geturl(self):
        return follower.BASE + '42/finality/certificate.bin'


class ObserverTests(unittest.TestCase):
    def test_fetch_requires_exact_successor(self):
        record = b'ARQ_LOCAL_COMMIT_V2' + (42).to_bytes(8, 'little') + bytes(60)
        with patch.object(follower.urllib.request, 'urlopen', return_value=Response(record)):
            self.assertEqual(follower.fetch(42), record)
        for data in [b'', record[:40], b'X'+record[1:],
                     record[:19]+(43).to_bytes(8, 'little')+record[27:]]:
            with patch.object(follower.urllib.request, 'urlopen', return_value=Response(data)):
                with self.assertRaises(ValueError):
                    follower.fetch(42)

    def test_bad_pack_preserves_source(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as work:
            blocks = Path(work)
            raw = blocks/'42'
            raw.write_bytes(b'original')
            with patch.object(follower,'BLOCKS',blocks), patch.object(
                    follower.subprocess,'check_output',side_effect=[b'packed', b'wrong']):
                with self.assertRaises(ValueError):
                    follower.pack(42)
            self.assertEqual(raw.read_bytes(), b'original')
            self.assertFalse(raw.with_suffix('.zst').exists())

    def test_reject_foreign_chain(self):
        with patch.object(follower.subprocess,'check_output',return_value='chain=unknown height=42 root=bad'):
            with self.assertRaises(ValueError):
                follower.status()

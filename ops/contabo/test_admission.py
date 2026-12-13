"""A private proposal directory must be accessible to all local validator seats."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import fleet


class Admission(unittest.TestCase):
    def test_owner_required_before_preflight(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            rounds = root / "rounds"
            rounds.mkdir()
            with patch.object(fleet, "ROUNDS", rounds), patch.object(fleet, "STATE", root), \
                    patch.object(fleet, "status", side_effect=RuntimeError("preflight")) as status:
                with patch.object(os, "geteuid", return_value=rounds.stat().st_uid+1):
                    with self.assertRaisesRegex(PermissionError, "service account"):
                        fleet.propose(b"candidate", "01"*32)
                status.assert_not_called()
                self.assertEqual(list(rounds.iterdir()), [])
                with self.assertRaisesRegex(RuntimeError, "preflight"):
                    fleet.propose(b"candidate", "01"*32)
                status.assert_called_once_with(0)


if __name__ == "__main__":
    unittest.main()

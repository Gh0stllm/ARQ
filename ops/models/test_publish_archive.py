import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch


class PublisherTest(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location('controller', Path(__file__).with_name('publish_archive.py'))
        self.c = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, restore_archive=Mock()):
            spec.loader.exec_module(self.c)
        self.c.healthy = Mock()
        self.c.time = Mock()

    def test_wait_for_public_head(self):
        self.c.read.side_effect = [{'height':81179}, {'height':81180}]
        self.c.wait_for_head(81180,81179)
        self.c.time.sleep.assert_called_once_with(.2)
        self.c.healthy.assert_called_once()

    def test_never_skips_an_invalid_order(self):
        for height in (81178,81179,True,'81180'):
            with self.assertRaises(ValueError):
                self.c.wait_for_head(height,81179)
        self.c.read.assert_not_called()

    def test_stuck_publication_stops(self):
        self.c.read.return_value = {'height':81179}
        with self.assertRaises(RuntimeError):
            self.c.wait_for_head(81180,81179)
        self.assertEqual(self.c.time.sleep.call_count,30)

    def test_unhealthy_guard_stops_immediately(self):
        self.c.read.return_value = {'height':81179}
        self.c.healthy.side_effect = RuntimeError('guard')
        with self.assertRaisesRegex(RuntimeError,'guard'):
            self.c.wait_for_head(81180,81179)
        self.c.time.sleep.assert_not_called()

    def test_missing_guard_suspends_permit_until_fresh(self):
        missing = FileNotFoundError(2, 'missing', '/run/arq-qwen-guard/health.json')
        self.c.FLAG = Mock()
        self.c.healthy.side_effect = [missing, None]
        self.c.wait_for_guard()
        self.c.FLAG.unlink.assert_called_once_with(missing_ok=True)
        self.c.time.sleep.assert_called_once_with(1)
        self.assertEqual(self.c.healthy.call_count, 2)

    def test_missing_guard_is_bounded(self):
        self.c.FLAG = Mock()
        self.c.healthy.side_effect = FileNotFoundError(2, 'missing', '/run/arq-qwen-guard/health.json')
        with self.assertRaises(FileNotFoundError):
            self.c.wait_for_guard()
        self.assertEqual(self.c.time.sleep.call_count, 60)
        self.assertEqual(self.c.FLAG.unlink.call_count, 61)

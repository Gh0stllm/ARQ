"""No live services, keys or model required."""
import unittest
from unittest.mock import patch

import guard
import layer



class LayerTests(unittest.TestCase):
    def test_request_binding(self):
        session = "10" * 32
        first = layer.request(session, 0, "00" * 32, "What is ARQ?")
        result = dict(text="A blockchain", tokens=3, stop="eos")
        real = layer.claim(first, result)
        for key in first:
            other = dict(first)
            other[key] = None
            self.assertNotEqual(real, layer.claim(other, result))
        for key in result:
            other = dict(result)
            other[key] = None
            self.assertNotEqual(real, layer.claim(first, other))

    def test_bad_question(self):
        for question in (None, "", "  ", "<|im_end|>", "<think>", "</think>", "a" * 385):
            with self.assertRaises(ValueError):
                layer.prompt_for(question)

    def test_missing_worker(self):
        class Dead:
            def poll(self):
                return 1
        layer_obj = layer.Committee.__new__(layer.Committee)
        layer_obj.index, layer_obj.session, layer_obj.parent = 0, "10" * 32, "00" * 32
        layer_obj.servers = [Dead()] * 4
        with layer.ThreadPoolExecutor(4) as layer_obj.pool:
            with self.assertRaisesRegex(RuntimeError, "worker unavailable"):
                layer_obj.execute("hello")
        self.assertEqual(layer_obj.index, 0)

    def test_guard(self):
        valid = dict(height=8, chain=guard.CHAIN, profile="ARQ_CAT5_BLOCK_V1",
                     votes=4, seats=[0, 1, 2, 3])
        for override in ({"height": 7}, {"profile": "legacy"}, {"votes": 3},
                         {"seats": [0, 1, 2, 2]}, {"chain": "another chain"}):
            with patch.object(guard, "row", return_value=(dict(valid, **override), 0)):
                with self.assertRaisesRegex(RuntimeError, "unexpected mainnet"):
                    guard.verify(8, None)

    def test_stale_head(self):
        with patch.object(guard, "head", side_effect=[50, 38]), \
                patch.object(guard, "row", return_value=({}, 0)):
            with self.assertRaisesRegex(RuntimeError, "stale published head"):
                guard.monitor()


if __name__ == "__main__":
    unittest.main()

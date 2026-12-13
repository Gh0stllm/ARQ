import unittest
from unittest.mock import patch
import chat


class Tests(unittest.TestCase):
    def test_scope(self):
        question = "What is ARQ and how does it work?"
        base = chat.instructions([question])
        self.assertIn("vote on blocks", base)
        self.assertNotIn("wGH0ST", base)
        self.assertNotIn("AI signatures", base)
        self.assertIn("wGH0ST", chat.instructions([question, "ARQ", "What about gas?"]))
        self.assertNotIn("ARQ", chat.instructions(["What is the capital of Australia?"]))

    def test_turns(self):
        for data in [["hello", "there"], [], ["<|im_start|>user"], ["🐾" * 130], [None], [" "], "oops"]:
            with self.assertRaises(ValueError):
                chat.prepare(data)
        msg = chat.format_chat(chat.prepare(["Where?", "Rome.", "Which country?"]))
        self.assertIn("assistant\nRome.<|im_end|>\n<|im_start|>user\nWhich country?", msg)

    @patch("chat.healthy", return_value=101)
    def test_queue(self, health):
        c = chat.Chat(None)
        req = {"id": "a"*64, "turns": ["Hello"]}
        for _ in range(3):
            self.assertEqual(c.handle("/api/ask", req, "a")[0], 202)
        self.assertEqual(len(c.pending), 1)
        self.assertEqual(c.handle("/api/ask", dict(req, turns=["Changed"]), "a")[0], 409)
        self.assertEqual(c.handle("/api/ask", dict(req, id="b"*64), "a")[0], 429)
        for i in range(1, chat.CAPACITY):
            self.assertEqual(c.handle("/api/ask", dict(req, id=str(i)*64), str(i))[1]["ahead"], i)
        self.assertEqual(c.handle("/api/ask", dict(req, id="b"*64), "other")[0], 429)
        c.pending.popleft()["done"] = 1
        with patch("chat.time.monotonic", return_value=400):
            self.assertEqual(c.handle("/api/poll", req, "a")[0], 404)
        health.return_value = None
        self.assertEqual(c.handle("/api/ask", req, "a")[0], 503)


if __name__ == "__main__":
    unittest.main()

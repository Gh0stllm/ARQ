import unittest
import guard
import knowledge


class Notes(unittest.TestCase):
    def test_project_routes(self):
        for text, fact in [
            ("What is GH0ST?", "Robinhood Chain"),
            ("How is Ghost related to ARQ?", "GH0ST ecosystem"),
            ("What is wGH0ST?", "escrow"),
            ("What is ARQ EVM gas?", "wGH0ST"),
            ("What is ARQ's genesis supply?", "100,000,000"),
            ("What is Category 5 security on ARQ?", "SLH-DSA"),
            ("How do I bridge GH0ST?", "locks original GH0ST"),
            ("How does wGH0ST move between Robinhood and ARQ?", "burns wGH0ST"),
            ("Is Qwen inference on chain?", "ARQ execution layer"),
            ("What is GH0ST Forge?", "classifiers"),
        ]:
            with self.subTest(text=text):
                notes, sources = knowledge.reference([text])
                self.assertIn(fact, " ".join(notes))
                self.assertTrue(sources)

    def test_live_block(self):
        notes, sources = knowledge.reference(["Current ARQ block height?"], dict(height=17, count=2))
        self.assertIn("#17", notes[0])
        self.assertTrue(sources[0][1].endswith("#block/17"))

    def test_projection(self):
        block = dict(height=12, root="r", archive_sha256="c", votes=4,
                     transaction_count=7, transactions=[
                         dict(tx=str(i), action="transfer", sender="do not copy") for i in range(7)])
        feed = guard.public_block((block, 0))
        self.assertEqual(feed["count"], 7)
        self.assertEqual(len(feed["txs"]), 3)
        self.assertNotIn("sender", str(feed))
        block.update(transaction_count=0, transactions=[])
        self.assertEqual(guard.public_block((block, 0))["txs"], [])


if __name__ == "__main__":
    unittest.main()

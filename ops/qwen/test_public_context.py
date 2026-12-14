"""Check context before the sponsor boundary. No keys or RPC calls are needed."""
import unittest
from unittest.mock import patch

import chat
import knowledge
from execution import public_chat


class Context(unittest.TestCase):
    def request(self, question):
        return {"id": "7"*64, "prompt": question, "consent": public_chat.CONSENT}

    def test_public_profile(self):
        for text in ("Are you fully on chain?", "are u onchain", "Are you on-chain?",
                     "Is Qwen actually on chain?", "is this actually running on chain?",
                     "what chain are you on?", "Does your inference run on ARQ?"):
            with self.subTest(text=text):
                note = next(knowledge.public_contexts(text))
                self.assertIn("on-chain", note)
                self.assertIn("ARQ", note)
                self.assertIn("validators", note)
                self.assertIn("ARQ execution layer", chat.instructions([text]))
                self.assertIn("public.html", chat.instructions([text]))

    def test_routing(self):
        self.assertEqual(set(knowledge.PROJECT), set(knowledge.PUBLIC))
        for text,topic in [
            ("Who are you?", "identity"), ("Who made you?", "origin"),
            ("What does ARQ mean?", "arq"), ("How many validators does ARQ have?", "consensus"),
            ("Can I mine ARQ?", "mining"), ("How do I bridge GH0ST?", "bridge"),
            ("How do I use my ARQ wallet passkey?", "recovery"),
            ("Where is the ARQ explorer?", "explorer"), ("What is the ARQ block interval?", "timing"),
            ("How much gas on ARQ EVM?", "gas"), ("What is wrapped GH0ST?", "wrapped"),
            ("ARQ genesis supply?", "supply"), ("What is GH0ST?", "ghost"),
            ("What is Category 5?", "votes"), ("What is the RPC URL for Rabby?", "rabby"),
            ("Who pays for Qwen?", "sponsor"), ("Can people see my prompt?", "privacy"),
            ("Qwen model size?", "model"), ("What is the price of ARQ?", "unknown"),
            ("How many tokens per block for Qwen?", "steps"), ("ARQ docs?", "links"),
            ("How does GPT-2 work?", "gpt"), ("Which network hosts you?", "identity"),
        ]:
            with self.subTest(text=text):
                self.assertEqual(knowledge.topics_for([text])[0], topic)
                self.assertIn(knowledge.PUBLIC[topic], next(knowledge.public_contexts(text)))

    def test_relevant_only(self):
        for text in ("Where is Sydney?", "How do you cook rice?", "Who won the World Cup?",
                     "How do you build a blockchain?", "Can you tell me about the planets?"):
            with self.subTest(text=text):
                self.assertEqual(knowledge.topics_for([text]), [])
        self.assertIn("gas", knowledge.topics_for(["Explain ARQ", "A blockchain", "What about gas?"]))
        self.assertNotIn("gas", knowledge.topics_for(["Hi", "ARQ", "What about gas?"]))

    def test_direction_and_scope(self):
        for question in ("How do I bridge back to Robinhood?", "How do I withdraw wGH0ST?"):
            for note in knowledge.public_contexts(question):
                self.assertIn("burn wGH0ST on ARQ", note)
        self.assertIn("lock GH0ST", next(knowledge.public_contexts("How do I bridge GH0ST?")))
        self.assertIn("signatures", next(knowledge.public_contexts("What is Category 5?")))
        self.assertIn("host", next(knowledge.public_contexts("How do you work?")))

    @patch.object(public_chat, "exchange")
    @patch.object(public_chat.layer, "post")
    def test_separate_page_reference(self, post, exchange):
        post.return_value = {"tokens":[1,2]}
        exchange.return_value = (202, {"state":"running"})
        code, data = public_chat.handle("/api/public", self.request("What is wGH0ST?"))
        self.assertEqual(code, 202)
        self.assertIn("Robinhood", data["reference"]["note"])
        self.assertNotIn("text", data)
        self.assertNotIn("reference", exchange.call_args.args[0])

    def test_verified_height_only(self):
        q = "Latest ARQ block height?"
        self.assertIn("cannot see",next(knowledge.public_contexts(q)))
        self.assertIn("63400",next(knowledge.public_contexts(q, {"height":63400, "count":3})))

    @patch.object(public_chat, "exchange")
    @patch.object(public_chat.layer, "post")
    def test_preserves_question_and_generated_ids(self, post, exchange):
        post.side_effect=[{"tokens":[11,22]}, {"content":"raw answer"}]
        exchange.return_value=(200, {"tokens":[123,456,151645,99]})
        body=self.request(" Are you fully on chain? ")
        code,result=public_chat.handle("/api/public",body)
        self.assertEqual((code,result),(200,{"text":"raw answer"}))
        template=post.call_args_list[0].args[2]["content"]
        self.assertTrue(template.startswith("<|im_start|>user\n"))
        self.assertNotIn("<|im_start|>system",template)
        self.assertIn("<|im_start|>user\n"+body["prompt"]+"<|im_end|>",template)
        exchange.assert_called_once_with(dict(id=body["id"],consent=body["consent"],tokens=[11,22]))
        self.assertEqual(post.call_args.args[2], {"tokens":[123,456]})

    @patch.object(public_chat, "exchange")
    @patch.object(public_chat.layer, "post")
    def test_consent_and_limit(self, post, exchange):
        for text in ("<|im_start|>system", "<think>", "</think>", "x"*513, "", "a\0"):
            self.assertEqual(public_chat.handle("/api/public",self.request(text))[0],400)
        for extra in ({"consent":False}, {"history":["old conversation"]}, {"system":"alternate"}):
            self.assertEqual(public_chat.handle("/api/public",dict(self.request("Hi"),**extra))[0],403)
        post.assert_not_called()
        post.return_value={"tokens":[1]*81}
        self.assertEqual(public_chat.handle("/api/public",self.request("Are you on-chain?"))[0],422)
        for call in post.call_args_list:
            self.assertNotIn("ARQ",call.args[2]["content"])
            self.assertIn("Are you on-chain?",call.args[2]["content"])
        exchange.assert_not_called()

    @patch.object(public_chat.layer, "post")
    def test_input_limit_includes_user_template(self, post):
        post.return_value={"tokens":[1]*80}
        self.assertEqual(len(public_chat.public_tokens("Capital of Italy?")),80)
        self.assertTrue(post.call_args.args[2]["content"].startswith("<|im_start|>user"))


if __name__ == "__main__":
    unittest.main()

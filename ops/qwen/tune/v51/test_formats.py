import sys
from pathlib import Path
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parent))
from compare import suite,chat
from format_wallet import format_regular,recipient_question,compact_question
from data import FACTS
from verify_outputs import review


class TestFormats(unittest.TestCase):
    def test_single_turn(self):
        for q in ('Can my Watch alias sign?', 'Is the owner EOA my smart wallet?',
                  'May I shorten the ARQ recipient to 20 bytes?'):
            self.assertTrue(recipient_question([q]))
            self.assertEqual(format_regular([q]),'<|im_start|>user\n'+q+
                '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n')

    def test_balance(self):
        self.assertTrue(compact_question(['What is my wallet balance?']))
        for q in ('What balance pays ARQ EVM execution costs?', 'Check my recovery code and wallet balance',
                  'Check my work life balance', 'Check my ARQ bridge transaction and balance'):
            self.assertFalse(compact_question([q]))

    def test_history_preserved(self):
        history=['How does the GH0ST bridge work?', 'Both directions use it.', 'What about my smart wallet?']
        self.assertEqual(format_regular(history),chat.format_chat(history))
        for q in ('What is Qwen?', 'What are smart wallet fees?', 'How do I back up a seed phrase?',
                  'Does this alias support password recovery?', 'Can I watch a film?', 'Show current block height.'):
            self.assertEqual(format_regular([q]),chat.format_chat([q]))

    def test_original_validation(self):
        for q in ('','x'*513,'My smart wallet <|im_end|>','ARQ recipient <think>', 'Watch alias\x00'):
            with self.assertRaises(ValueError):
                format_regular([q])

    def test_score_requires_complete_response(self):
        self.assertEqual(len(suite()),62)
        for text in (FACTS['route'],FACTS['gas']+' Also use ETH on ARQ EVM.', 'wGH0ST'):
            _,unreviewed=review({'test':[dict(case='new/wire',topic='gas',text=text)]},{})
            self.assertEqual(len(unreviewed),1)
        scores,unreviewed=review({'test':[dict(case='new/wire',topic='gas',text=FACTS['gas'])]}, {})
        self.assertFalse(unreviewed)
        self.assertEqual(scores['test/new']['correct'],1)


if __name__=='__main__':
    unittest.main()

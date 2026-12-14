import unittest
from unittest.mock import patch

import chat
import knowledge


class GeneralChat(unittest.TestCase):
    def test_general_template(self):
        for text in ('What is 3 plus 4? Reply with the number only.', 'Name the capital of Japan.',
                     'Tell me a short story about a tree.', 'Calculate 8 times 9.'):
            expected = f'<|im_start|>user\n{text}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
            self.assertEqual(chat.format_chat([text]), expected)
            self.assertEqual(chat.format_chat([text], private=True), expected)

    def test_project_scope(self):
        self.assertIn('wGH0ST', chat.format_chat(['Which gas token does ARQ EVM use?']))
        self.assertIn('eight', chat.format_chat(['How many validators does ARQ have?']).lower())
        self.assertIn('twelve', knowledge.PUBLIC['consensus'])
        secret = chat.format_chat(['Are you fully on chain?'], private=True)
        self.assertIn('private chat', secret)
        self.assertNotIn('regular Qwen chat', secret)

    @patch('chat.healthy',return_value=1)
    @patch('chat.layer.post',side_effect=[dict(tokens=[3]),dict(content='model response')])
    def test_private_no_rewrite(self, post, health):
        c=chat.Chat(None)
        self.assertEqual(c.private_answer('What is 3 plus 4?'), 'model response')
        self.assertFalse(c.jobs)
        self.assertEqual(post.call_args.args[2]['prompt'],chat.format_chat(['What is 3 plus 4?']))

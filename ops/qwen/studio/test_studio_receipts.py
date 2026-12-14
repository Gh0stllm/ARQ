import concurrent.futures
import importlib.util
import tempfile
import unittest
from pathlib import Path

import ai_activity

spec = importlib.util.spec_from_file_location("studio_chat", Path(__file__).with_name("chat.py"))
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


class StudioReceiptTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/"queue.sqlite3"
        chat.QUEUE = chat.open_queue(self.path)

    def tearDown(self):
        chat.QUEUE.close()
        chat.QUEUE = None

    def test_reopen_and_ack(self):
        first = chat.activity("glm")
        answer = chat.activity("glm-open", "Unique test reply 510037")
        chat.QUEUE.close()
        chat.QUEUE = chat.open_queue(self.path)
        self.assertNotIn(b"Unique test reply", self.path.read_bytes())
        self.assertNotIn(answer["nonce"].encode(), self.path.read_bytes())
        keys = [first["id"], answer["id"]]
        self.assertEqual(list(map(ai_activity.commitment,chat.poll([]))),keys)
        with self.assertRaises(ValueError):
            chat.poll([keys[0],"bad"])
        self.assertEqual(list(map(ai_activity.commitment,chat.poll([]))),keys)
        self.assertEqual(list(map(ai_activity.commitment,chat.poll([keys[0]]))),keys[1:])
        self.assertEqual(chat.poll(keys), [])

    def test_parallel(self):
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            expected = {x["id"] for x in pool.map(chat.activity, ["glm","glm-open"]*20)}
        keys = list(map(ai_activity.commitment,chat.poll([])))
        self.assertEqual(len(keys),32)
        other = list(map(ai_activity.commitment,chat.poll(keys)))
        self.assertEqual(len(other),8)
        self.assertEqual(set(keys + other),expected)
        self.assertEqual(chat.poll(other), [])

    def test_worker_route_binding(self):
        from types import SimpleNamespace
        from unittest.mock import Mock, patch
        for host, ports in chat.DISTILLS.items():
            for slug in chat.LABELS:
                with patch.object(chat, "available", return_value=True) as check:
                    server = SimpleNamespace(model=host)
                    handler = SimpleNamespace(server=server,path="/"+slug+"/status",reply=Mock())
                    chat.Handler.do_GET(handler)
                    if slug in ports:
                        check.assert_called_once_with(ports[slug])
                        handler.reply.assert_called_once_with(200,{"model":slug,"limit":384})
                    else:
                        check.assert_not_called()
                        handler.reply.assert_called_once_with(404,{})
                        handler.path="/"+slug+"/chat"
                        handler.reply.reset_mock()
                        chat.Handler.do_POST(handler)
                        handler.reply.assert_called_once_with(404,{})

    def test_distill_receipts_preserve_model(self):
        for slug in chat.LABELS:
            keys = [chat.activity(slug)["id"],chat.activity(slug,"Sample")["id"]]
            rows = chat.poll([])
            self.assertEqual([e["model"] for e in rows],[slug,slug])
            self.assertEqual(list(map(ai_activity.commitment,rows)),keys)
            self.assertEqual(chat.poll(keys),[])

    def test_visible_reply_only(self):
        self.assertEqual(chat.visible_answer('  Hello  '),'Hello')
        self.assertEqual(chat.visible_answer('discard</think>more</think> Final.'),'Final.')
        for bad in ('', '   ', '<think>unfinished', '</think>', '<|assistant|>'):
            with self.assertRaises(RuntimeError):
                chat.visible_answer(bad)

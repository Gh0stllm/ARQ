from ai_budget import Budget, CAP, WINDOW, quote
import tempfile,sqlite3,unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from pathlib import Path

class BudgetTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'cap.db'
        self.b=Budget(self.path)
        self.prompt=[12]*12
    def test_rollover(self):
        self.assertEqual(CAP,100000000000)
        self.assertEqual(quote(self.prompt,100),11980000)
        with patch('ai_budget.time.time',return_value=20):
            with sqlite3.connect(self.path) as db:
                db.execute('INSERT INTO reservations VALUES(?,?,?,NULL)',('old',CAP,10))
            with self.assertRaises(ValueError):self.b.reserve('x',self.prompt,100)
            self.b.confirm('old')
        with patch('ai_budget.time.time',return_value=20+WINDOW-.1):
            with self.assertRaises(ValueError):Budget(self.path).reserve('x',self.prompt,100)
        with patch('ai_budget.time.time',return_value=20+WINDOW):
            self.b.reserve('x',self.prompt,100)
            with self.assertRaises(sqlite3.IntegrityError):self.b.reserve('x',self.prompt,100)
    def test_race_pending(self):
        with sqlite3.connect(self.path) as db:
            db.execute('INSERT INTO reservations VALUES(?,?,?,NULL)',('old',CAP-11980000,0))
        def attempt(i):
            try:self.b.reserve(str(i),self.prompt,100);return 1
            except ValueError:return 0
        with ThreadPoolExecutor(12) as pool:
            self.assertEqual(sum(pool.map(attempt,range(48))),1)
        with self.assertRaises(ValueError):Budget(self.path).reserve('new',[0],1)
    def test_fast_quote(self):
        self.assertEqual(quote(self.prompt,200,fast=True),22980000)
        with self.assertRaises(ValueError):quote(self.prompt,201,fast=True)
    def test_bad_request(self):
        for prompt,limit in [([],2),([50257],1),([-1],1),([True],1),([0],101),([1]*13,3)]:
            with self.assertRaises(ValueError):self.b.reserve('bad',prompt,limit)

if __name__=='__main__':unittest.main()

import time
import unittest
from faults import Schedule
from gate import Gate


class ScheduleTest(unittest.TestCase):
    def test_consecutive_deferrals(self):
        schedule = Schedule()
        for decision in ('ready', 'disagreement', 'ready', 'unavailable', 'ready'):
            before = schedule.mode
            for _ in range(3):
                schedule.observe('deadline')
                self.assertEqual(schedule.mode, before)
            schedule.observe(decision)
        self.assertIsNone(schedule.mode)
        self.assertEqual(schedule.completed, 5)

    def test_bad_response_still_fails(self):
        s = Schedule()
        for decision in ('stale', 'invalid', 'unavailable', 'disagreement'):
            with self.assertRaises(RuntimeError):
                s.observe(decision)
        s.observe('ready')
        with self.assertRaises(RuntimeError):
            s.observe('ready')

    def test_same_four_jobs_after_timeout(self):
        calls = []
        def decode(path, seat, prefix, count):
            calls.append(seat)
            return (8,)*count
        s, gate = Schedule(), Gate(None,decode)
        try:
            for deadline in (-1, -1, time.monotonic()+2):
                gate.prepare([1],20)
                ids, decision = gate.select([1],20,deadline)
                s.observe(decision)
            self.assertEqual(sorted(calls),[0,1,2,3])
            self.assertEqual(ids,(8,)*20)
            self.assertEqual(s.mode,'disagreement')
        finally:
            gate.close()

import importlib.util
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from execution.warm_successor import next_slice


class Timing(unittest.TestCase):
    def test_do_not_race_guard(self):
        spec=importlib.util.spec_from_file_location('activity',Path(__file__).resolve().parents[1]/'public/successor_activity.py')
        activity=importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules,{'fleet':unittest.mock.Mock(),'dispatch':unittest.mock.Mock(),
                                    'coordination':unittest.mock.Mock(),'proof_archive':unittest.mock.Mock()}):
            spec.loader.exec_module(activity)
        for age in (.14,.37,.58):
            self.assertEqual(activity.batch_window(70,age,True,69),'wait')
            self.assertEqual(activity.batch_window(70,age,True,70),'submit')
            self.assertEqual(activity.batch_window(70,age,False,None),'submit')
        self.assertEqual(activity.batch_window(70,.95,True,None),'submit')
        self.assertEqual(activity.batch_window(70,1.25,True,70),'skip')

    def test_only_committed_prefix(self):
        sample=dict(active='true',updated='11',limit='120',prompt='3,4',tokens='5,6')
        self.assertEqual(next_slice(sample),bytes([20,3,0,0,0,4,0,0,0,5,0,0,0,6,0,0,0]))
        self.assertIsNone(next_slice(dict(sample,active='false')))
        with self.assertRaises(ValueError):
            next_slice(dict(sample,tokens='151936'))

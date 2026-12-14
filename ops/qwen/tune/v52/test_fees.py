import unittest
from quality import check_gas, FACTS, cases


class Fees(unittest.TestCase):
    def test_reversed(self):
        self.assertFalse(check_gas('Robinhood Chain gas is paid in wGH0ST. ARQ EVM gas is paid in ETH.'))
        self.assertFalse(check_gas('ARQ EVM fees are paid in ETH.'))
        self.assertFalse(check_gas(FACTS['gas']+' Robinhood gas uses ARQ.'))
        self.assertTrue(check_gas(FACTS['gas']))

    def test_size(self):
        self.assertEqual(len(cases()),82)


if __name__=='__main__':
    unittest.main()

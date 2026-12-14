"""Offline comparison of equal-weight certificate thresholds.

This enumerates possible signer sets only. There is no signing, networking,
leader selection or change to the production threshold. A possible conflicting
pair means both certificates could meet the counting rule if every common
signer equivocates. It is not a claim that a fork occurred.
"""
from itertools import combinations
import unittest


def review(placement, threshold):
    seats = sum(placement)
    if not placement or min(placement) < 1 or not 1 <= threshold <= seats:
        raise ValueError("invalid placement or threshold")
    # Only minimal quorums need to be checked. Any larger pair contains
    # a pair of these sets and cannot have a smaller intersection.
    eligible = [sum(1 << i for i in group)
                for group in combinations(range(seats), threshold)]
    hosts = []
    start = 0
    for size in placement:
        hosts.append(((1 << size) - 1) << start)
        start += size
    can_progress = [any(mask & group == 0 for group in eligible) for mask in hosts]
    conflict = [False] * len(hosts)
    smallest = threshold
    for first, second in combinations(eligible, 2):
        common = first & second
        smallest = min(smallest, bin(common).count('1'))
        if smallest <= max(placement):
            for i, host in enumerate(hosts):
                if common & ~host == 0:
                    conflict[i] = True
    return len(eligible), smallest, can_progress, conflict


class QuorumModel(unittest.TestCase):
    def test_eight_of_twelve(self):
        self.assertEqual(review((4,4,4), 8),
                         (495, 4, [True]*3, [True]*3))

    def test_nine_of_twelve(self):
        self.assertEqual(review((4,4,4), 9),
                         (220, 6, [False]*3, [False]*3))

    def test_nine_of_thirteen_independent(self):
        self.assertEqual(review((4,4,4,1), 9),
                         (715, 5, [True]*4, [False]*4))

    def test_colocated_extra_seat(self):
        self.assertEqual(review((5,4,4), 9),
                         (715, 5, [False, True, True], [True, False, False]))

    def test_single_host_gap_is_unavoidable_on_three_hosts(self):
        # If every pair of surviving hosts can certify, the pair AB and
        # the pair AC overlap only in A. No veto by an offline fourth
        # party changes that intersection.
        for threshold in range(1, 13):
            enough_after_loss = threshold <= 8
            intersection_exceeds_one_host = 2*threshold - 12 > 4
            self.assertFalse(enough_after_loss and intersection_exceeds_one_host)


if __name__ == '__main__':
    unittest.main()

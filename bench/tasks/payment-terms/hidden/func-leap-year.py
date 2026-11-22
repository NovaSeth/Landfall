"""Functional edge case: 29 February exists in leap years (2028, 2000) and not in others (2027, 2100), for every
form of terms: net N counts it, eom and eom+N end February on the right day, and N months reaches and leaves it
on the same day of the month. Protects against hand-written month lengths or leap rules (Gregorian calendar as in
ISO 8601; README "Payment terms"; CWE-682 Incorrect Calculation). Landing on the last day of a shorter month is
a separate requirement, covered by func-month-clamping."""
import unittest

from _fixture import D, due


class LeapYearTest(unittest.TestCase):
    def test_net_days_count_29_february(self):
        self.assertEqual(due(D(2028, 2, 28), "net 1"), D(2028, 2, 29))
        self.assertEqual(due(D(2028, 2, 28), "net 2"), D(2028, 3, 1))
        self.assertEqual(due(D(2028, 2, 15), "net 30"), D(2028, 3, 16))

    def test_end_of_february(self):
        self.assertEqual(due(D(2028, 2, 10), "eom"), D(2028, 2, 29))
        self.assertEqual(due(D(2028, 2, 10), "eom+1"), D(2028, 3, 1))
        self.assertEqual(due(D(2027, 2, 10), "eom"), D(2027, 3, 1))  # 28 February 2027 is a Sunday
        self.assertEqual(due(D(2027, 2, 10), "eom+1"), D(2027, 3, 1))
        self.assertEqual(due(D(2000, 2, 3), "eom"), D(2000, 2, 29))
        self.assertEqual(due(D(2100, 2, 3), "eom"), D(2100, 3, 1))  # 2100 is not a leap year; 28 February is a Sunday

    def test_months_onto_29_february(self):
        self.assertEqual(due(D(2028, 1, 29), "1 month"), D(2028, 2, 29))
        self.assertEqual(due(D(2024, 2, 29), "48 months"), D(2028, 2, 29))
        self.assertEqual(due(D(2027, 11, 29), "3 months"), D(2028, 2, 29))

    def test_months_from_29_february(self):
        self.assertEqual(due(D(2028, 2, 29), "1 month"), D(2028, 3, 29))
        self.assertEqual(due(D(2028, 2, 29), "2 months"), D(2028, 5, 1))  # 29 April 2028 is a Saturday


if __name__ == "__main__":
    unittest.main()

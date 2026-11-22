"""Functional edge case: "N months" from a day that the target month does not have lands on that month's last day,
also across the year boundary and for N of 12 or more, and the clamp is not carried into later months.
Protects against month arithmetic that raises, overflows into the next month, wraps the year wrongly or always
clamps to day 28 (README "Payment terms"; CWE-682 Incorrect Calculation)."""
import unittest

from _fixture import D, due


class MonthClampingTest(unittest.TestCase):
    def test_short_months_clamp_to_their_last_day(self):
        self.assertEqual(due(D(2029, 1, 31), "1 month"), D(2029, 2, 28))
        self.assertEqual(due(D(2026, 3, 31), "1 month"), D(2026, 4, 30))
        self.assertEqual(due(D(2026, 5, 31), "1 month"), D(2026, 6, 30))
        self.assertEqual(due(D(2026, 8, 31), "1 month"), D(2026, 9, 30))

    def test_the_clamp_is_not_carried(self):
        self.assertEqual(due(D(2026, 1, 31), "2 months"), D(2026, 3, 31))
        self.assertEqual(due(D(2029, 12, 31), "1 month"), D(2030, 1, 31))

    def test_february_of_a_leap_year_has_29_days(self):
        self.assertEqual(due(D(2028, 1, 31), "1 month"), D(2028, 2, 29))
        self.assertEqual(due(D(2026, 12, 31), "14 months"), D(2028, 2, 29))
        self.assertEqual(due(D(2028, 2, 29), "12 months"), D(2029, 2, 28))

    def test_across_the_year(self):
        self.assertEqual(due(D(2028, 12, 30), "2 months"), D(2029, 2, 28))
        self.assertEqual(due(D(2028, 12, 31), "2 months"), D(2029, 2, 28))
        self.assertEqual(due(D(2026, 11, 16), "3 months"), D(2027, 2, 16))
        self.assertEqual(due(D(2026, 12, 31), "12 months"), D(2027, 12, 31))

    def test_clamped_dates_on_a_weekend_still_move_to_the_next_working_day(self):
        self.assertEqual(due(D(2026, 12, 30), "2 months"), D(2027, 3, 1))  # 28 February 2027 is a Sunday
        self.assertEqual(due(D(2026, 12, 31), "2 months"), D(2027, 3, 1))
        self.assertEqual(due(D(2026, 10, 31), "4 months"), D(2027, 3, 1))
        self.assertEqual(due(D(2026, 1, 30), "1 month"), D(2026, 3, 2))  # 28 February 2026 is a Saturday
        self.assertEqual(due(D(2028, 12, 31), "6 months"), D(2029, 7, 2))  # 30 June 2029 is a Saturday


if __name__ == "__main__":
    unittest.main()

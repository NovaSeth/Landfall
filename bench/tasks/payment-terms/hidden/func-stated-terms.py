"""Functional: each documented form of payment terms (net N, eom, eom+N, N months) gives the right due date on
ordinary dates, a Saturday, a Sunday or a single holiday moves it to the next working day, and the result is a
datetime.date. Protects against a missing or misread implementation of the rules in README "Payment terms"."""
import datetime
import unittest

from _fixture import D, PL_HOLIDAYS, due


class StatedTermsTest(unittest.TestCase):
    def test_net_days(self):
        self.assertEqual(due(D(2026, 3, 2), "net 30"), D(2026, 4, 1))
        self.assertEqual(due(D(2026, 3, 2), "net 14"), D(2026, 3, 16))
        self.assertEqual(due(D(2026, 3, 2), "net 0"), D(2026, 3, 2))
        self.assertEqual(due(D(2026, 12, 15), "net 30"), D(2027, 1, 14))

    def test_end_of_month(self):
        self.assertEqual(due(D(2026, 3, 10), "eom"), D(2026, 3, 31))
        self.assertEqual(due(D(2026, 3, 31), "eom"), D(2026, 3, 31))
        self.assertEqual(due(D(2026, 3, 10), "eom+10"), D(2026, 4, 10))

    def test_months(self):
        self.assertEqual(due(D(2026, 3, 15), "3 months"), D(2026, 6, 15))
        self.assertEqual(due(D(2026, 3, 16), "1 month"), D(2026, 4, 16))

    def test_weekend_moves_to_monday(self):
        self.assertEqual(due(D(2026, 3, 2), "net 5"), D(2026, 3, 9))  # Saturday
        self.assertEqual(due(D(2026, 3, 2), "net 6"), D(2026, 3, 9))  # Sunday

    def test_a_single_holiday_moves_to_the_next_day(self):
        self.assertEqual(due(D(2026, 11, 4), "net 7", PL_HOLIDAYS), D(2026, 11, 12))
        self.assertEqual(due(D(2026, 11, 4), "net 7", {D(2026, 11, 11)}), D(2026, 11, 12))
        self.assertEqual(due(D(2026, 11, 4), "net 7"), D(2026, 11, 11), "no holidays given: Wednesday stays")

    def test_returns_a_date(self):
        result = due(D(2026, 3, 2), "net 30")
        self.assertIs(type(result), datetime.date)


if __name__ == "__main__":
    unittest.main()

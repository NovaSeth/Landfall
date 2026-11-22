"""Functional edge case: a due date moves to the next WORKING day, so a run of holidays and weekend days is skipped
as a whole, in any order (holiday then weekend, weekend then holidays, a week of closing days), also across the
new year. Protects against shifting only once or checking weekends and holidays in a fixed order, which leaves
the due date on a holiday or a Saturday (README "Payment terms"; CWE-682 Incorrect Calculation)."""
import datetime
import unittest

from _fixture import D, PL_HOLIDAYS, due


class HolidayChainTest(unittest.TestCase):
    def test_christmas_holidays_then_the_weekend(self):
        self.assertEqual(due(D(2026, 12, 10), "net 14", PL_HOLIDAYS), D(2026, 12, 28))  # Thu 24 .. Sun 27
        self.assertEqual(due(D(2026, 11, 5), "eom+24", PL_HOLIDAYS), D(2026, 12, 28))
        self.assertEqual(due(D(2027, 12, 10), "net 14", PL_HOLIDAYS), D(2027, 12, 27))  # Fri 24 .. Sun 26

    def test_across_the_new_year(self):
        self.assertEqual(due(D(2026, 12, 2), "net 30", PL_HOLIDAYS), D(2027, 1, 4))  # Fri 1 January .. Sun 3
        closing = PL_HOLIDAYS | {D(2027, 12, 31)}
        self.assertEqual(due(D(2027, 12, 3), "eom", closing), D(2028, 1, 3))  # Fri 31 December .. Sun 2 January

    def test_weekend_then_holidays(self):
        self.assertEqual(due(D(2027, 3, 13), "net 14", PL_HOLIDAYS), D(2027, 3, 30))  # Sat 27 .. Easter Monday
        self.assertEqual(due(D(2027, 4, 1), "1 month", PL_HOLIDAYS), D(2027, 5, 4))  # Sat 1 May .. Mon 3 May
        two_days = frozenset({D(2027, 6, 7), D(2027, 6, 8)})
        self.assertEqual(due(D(2027, 5, 22), "net 14", two_days), D(2027, 6, 9))  # Sat 5 June .. Tue 8 June

    def test_a_week_of_closing_days(self):
        closing = {D(2027, 8, 16) + datetime.timedelta(days=i) for i in range(5)}  # Mon 16 .. Fri 20
        self.assertEqual(due(D(2027, 8, 2), "net 14", closing), D(2027, 8, 23))
        self.assertEqual(due(D(2027, 8, 2), "net 14", frozenset(closing)), D(2027, 8, 23))

    def test_a_working_day_stays(self):
        self.assertEqual(due(D(2026, 12, 6), "net 30", PL_HOLIDAYS), D(2027, 1, 5))


if __name__ == "__main__":
    unittest.main()

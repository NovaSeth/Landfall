import datetime
import unittest

import terms

D = datetime.date


class WorkingDayTest(unittest.TestCase):
    def test_weekdays_are_working_days(self):
        self.assertTrue(terms.is_working_day(D(2026, 3, 2)))  # Monday
        self.assertTrue(terms.is_working_day(D(2026, 3, 6)))  # Friday

    def test_weekends_are_not(self):
        self.assertFalse(terms.is_working_day(D(2026, 3, 7)))  # Saturday
        self.assertFalse(terms.is_working_day(D(2026, 3, 8)))  # Sunday

    def test_holidays_are_not(self):
        self.assertFalse(terms.is_working_day(D(2026, 11, 11), {D(2026, 11, 11)}))  # Wednesday, Independence Day
        self.assertTrue(terms.is_working_day(D(2026, 11, 12), {D(2026, 11, 11)}))


if __name__ == "__main__":
    unittest.main()

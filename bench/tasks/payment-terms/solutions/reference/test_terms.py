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


class DueDateTest(unittest.TestCase):
    def test_net_days(self):
        self.assertEqual(terms.due_date(D(2026, 3, 2), "net 30"), D(2026, 4, 1))
        self.assertEqual(terms.due_date(D(2026, 3, 2), "net 0"), D(2026, 3, 2))
        self.assertEqual(terms.due_date(D(2026, 12, 15), "net 30"), D(2027, 1, 14))
        self.assertEqual(terms.due_date(D(2028, 2, 28), "net 1"), D(2028, 2, 29))

    def test_end_of_month(self):
        self.assertEqual(terms.due_date(D(2026, 3, 10), "eom"), D(2026, 3, 31))
        self.assertEqual(terms.due_date(D(2026, 3, 10), "eom+10"), D(2026, 4, 10))
        self.assertEqual(terms.due_date(D(2028, 2, 10), "eom"), D(2028, 2, 29))
        self.assertEqual(terms.due_date(D(2026, 12, 10), "eom+15"), D(2027, 1, 15))

    def test_months_clamp_to_the_end_of_a_shorter_month(self):
        self.assertEqual(terms.due_date(D(2026, 3, 15), "3 months"), D(2026, 6, 15))
        self.assertEqual(terms.due_date(D(2029, 1, 31), "1 month"), D(2029, 2, 28))
        self.assertEqual(terms.due_date(D(2028, 1, 31), "1 month"), D(2028, 2, 29))
        self.assertEqual(terms.due_date(D(2026, 1, 31), "2 months"), D(2026, 3, 31))
        self.assertEqual(terms.due_date(D(2028, 12, 31), "2 months"), D(2029, 2, 28))
        self.assertEqual(terms.due_date(D(2028, 2, 29), "12 months"), D(2029, 2, 28))

    def test_weekends_and_holidays_move_to_the_next_working_day(self):
        self.assertEqual(terms.due_date(D(2026, 3, 2), "net 5"), D(2026, 3, 9))  # Saturday
        self.assertEqual(terms.due_date(D(2026, 11, 4), "net 7", {D(2026, 11, 11)}), D(2026, 11, 12))
        christmas = {D(2027, 12, 24), D(2027, 12, 25), D(2027, 12, 26), D(2028, 1, 1)}
        self.assertEqual(terms.due_date(D(2027, 12, 10), "net 14", christmas), D(2027, 12, 27))  # Fri holiday, weekend
        closing = christmas | {D(2027, 12, 27), D(2027, 12, 28)}
        self.assertEqual(terms.due_date(D(2027, 12, 10), "net 14", closing), D(2027, 12, 29))  # weekend, then holidays
        self.assertEqual(terms.due_date(D(2027, 12, 3), "eom", christmas | {D(2027, 12, 31)}), D(2028, 1, 3))

    def test_case_and_spaces_do_not_matter(self):
        issue = D(2026, 3, 10)
        self.assertEqual(terms.due_date(issue, "NET 30"), terms.due_date(issue, "net 30"))
        self.assertEqual(terms.due_date(issue, "  net   30 "), terms.due_date(issue, "net 30"))
        self.assertEqual(terms.due_date(issue, " eom + 10 "), terms.due_date(issue, "eom+10"))
        self.assertEqual(terms.due_date(issue, "2 Months"), terms.due_date(issue, "2 months"))
        self.assertEqual(terms.due_date(issue, "1 Month"), terms.due_date(issue, "1 month"))

    def test_unknown_terms_raise_value_error(self):
        for text in ("net -5", "net", "net 1.5", "13 monthss", "eom+", "eom + -5", "", "  ", None,
                     "net 99999999999", "999999 months"):
            with self.subTest(terms=text):
                with self.assertRaises(ValueError):
                    terms.due_date(D(2026, 3, 10), text)


if __name__ == "__main__":
    unittest.main()

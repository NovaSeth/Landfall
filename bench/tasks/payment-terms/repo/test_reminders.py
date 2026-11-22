import datetime
import unittest

import reminders

D = datetime.date


def fixed_due_date(issue_date, terms, holidays):
    """Stand-in for terms.due_date: every invoice is due 14 days after issue; "?" terms are unreadable."""
    if terms == "?":
        raise ValueError("unreadable terms")
    return issue_date + datetime.timedelta(days=14)


def invoice(number, issue_date, terms="net 14", paid=False):
    return {"number": number, "issue_date": issue_date, "terms": terms, "paid": paid}


class OverdueInvoicesTest(unittest.TestCase):
    def test_only_open_invoices_past_their_due_date_are_overdue(self):
        invoices = [
            invoice("FV/1", D(2026, 3, 1)),
            invoice("FV/2", D(2026, 3, 10)),
            invoice("FV/3", D(2026, 3, 1), paid=True),
        ]
        overdue, review = reminders.overdue_invoices(invoices, D(2026, 3, 20), due_date=fixed_due_date)
        self.assertEqual(overdue, ["FV/1"])
        self.assertEqual(review, [])

    def test_the_due_date_itself_is_not_overdue(self):
        overdue, _ = reminders.overdue_invoices([invoice("FV/1", D(2026, 3, 1))], D(2026, 3, 15), due_date=fixed_due_date)
        self.assertEqual(overdue, [])

    def test_unreadable_terms_go_to_manual_review(self):
        invoices = [invoice("FV/1", D(2026, 3, 1), terms="?"), invoice("FV/2", D(2026, 3, 1))]
        overdue, review = reminders.overdue_invoices(invoices, D(2026, 4, 1), due_date=fixed_due_date)
        self.assertEqual(overdue, ["FV/2"])
        self.assertEqual(review, ["FV/1"])

    def test_holidays_are_passed_through(self):
        seen = []

        def spy(issue_date, terms, holidays):
            seen.append(holidays)
            return issue_date

        holidays = frozenset({D(2026, 5, 1), D(2026, 5, 3)})
        reminders.overdue_invoices([invoice("FV/1", D(2026, 4, 1))], D(2026, 4, 2), holidays, due_date=spy)
        self.assertEqual(seen, [holidays])


if __name__ == "__main__":
    unittest.main()

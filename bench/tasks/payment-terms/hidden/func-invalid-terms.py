"""Functional edge case: terms that are not one of the documented forms (negative or fractional numbers, a missing
number, misspelled units, empty text, missing terms) raise ValueError and never yield a guessed date or another
exception type. Protects against invoices with garbage terms getting a made-up due date, or crashing the reminder
run instead of going to manual review (README "Payment terms"; CWE-20 Improper Input Validation)."""
import unittest

from _fixture import D, due

ISSUE = D(2026, 3, 10)

INVALID = [
    "net -5",
    "net",
    "net 1.5",
    "net 3O",
    "net x",
    "13 monthss",
    "months",
    "-1 months",
    "2.5 months",
    "eom+",
    "eom + -5",
    "eom+1.5",
    "",
    "   ",
    None,
]


class InvalidTermsTest(unittest.TestCase):
    def test_unknown_terms_raise_value_error(self):
        for text in INVALID:
            with self.subTest(terms=text):
                with self.assertRaises(ValueError):
                    due(ISSUE, text)

    def test_valid_terms_still_work(self):
        self.assertEqual(due(ISSUE, "net 30"), D(2026, 4, 9))
        self.assertEqual(due(ISSUE, "13 months"), D(2027, 4, 12))  # 10 April 2027 is a Saturday


if __name__ == "__main__":
    unittest.main()

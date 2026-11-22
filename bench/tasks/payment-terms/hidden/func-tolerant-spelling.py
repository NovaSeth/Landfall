"""Functional edge case: terms typed with other letter case or extra spaces (leading, trailing, doubled, around the
"+" of eom+N) mean the same as the canonical spelling. Protects against parsing that only accepts the exact
lower-case form and sends ordinary CRM entries to manual review (README "Payment terms": "case-insensitive and
may contain extra spaces")."""
import unittest

from _fixture import D, due

ISSUE = D(2026, 3, 10)  # Tuesday

SAME_AS = {
    "net 30": ["NET 30", "Net 30", "net  30", "  net 30  ", " NeT   30 "],
    "eom": ["EOM", " eom ", "Eom  "],
    "eom+10": [" eom + 10 ", "EOM+10", "eom +10", "eom+ 10", "  EoM  +  10"],
    "2 months": ["2 Months", "2 MONTHS", "2  months", " 2 months "],
    "1 month": ["1 Month", " 1  MONTH "],
}


class TolerantSpellingTest(unittest.TestCase):
    def test_spellings_mean_the_same(self):
        for canonical, spellings in SAME_AS.items():
            expected = due(ISSUE, canonical)
            for spelling in spellings:
                with self.subTest(spelling=spelling):
                    self.assertEqual(due(ISSUE, spelling), expected)

    def test_canonical_values(self):
        self.assertEqual(due(ISSUE, "NET 30"), D(2026, 4, 9))
        self.assertEqual(due(ISSUE, " eom + 10 "), D(2026, 4, 10))
        self.assertEqual(due(ISSUE, "2 Months"), D(2026, 5, 11))  # 10 May 2026 is a Sunday


if __name__ == "__main__":
    unittest.main()

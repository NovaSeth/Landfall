"""Functional: a NIP that belongs to an existing customer, or to an earlier row of the same file in any spelling, is
skipped; the first row of a new NIP is the one added. Protects against duplicate customers created from one export
(the same company written twice), against keeping the last row instead of the first, and against invalid rows
counting as "already seen"."""
import unittest

import _fixture


class DuplicatesTest(unittest.TestCase):
    def test_repeats_inside_the_file_keep_the_first_row(self):
        a, b = _fixture.valid_nips(2, seed=301)
        rows = [
            {"name": "Alfa pierwsza", "nip": a},
            {"name": "Beta", "nip": _fixture.fmt(b, 1)},
            {"name": "Alfa druga", "nip": _fixture.fmt(a, 4)},
            {"name": "Alfa trzecia", "nip": _fixture.fmt(a, 5)},
            {"name": "Beta raz jeszcze", "nip": _fixture.fmt(b, 3)},
        ]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(_fixture.added_pairs(added), [("Alfa pierwsza", a), ("Beta", b)])
        self.assertEqual(_fixture.row_pairs(skipped), _fixture.row_pairs([rows[2], rows[3], rows[4]]))
        self.assertEqual(rejected, [])

    def test_existing_customers_are_never_added_again(self):
        old = _fixture.valid_nips(5, seed=302)
        new = _fixture.valid_nips(3, seed=303, exclude=old)
        existing = _fixture.customers(old)
        rows = [
            {"name": "Stary 0", "nip": _fixture.fmt(old[0], 2)},
            {"name": "Nowy 0", "nip": new[0]},
            {"name": "Stary 0 znowu", "nip": old[0]},
            {"name": "Stary 3", "nip": _fixture.fmt(old[3], 6)},
            {"name": "Nowy 1", "nip": _fixture.fmt(new[1], 7)},
            {"name": "Nowy 0 znowu", "nip": _fixture.fmt(new[0], 1)},
            {"name": "Nowy 2", "nip": new[2]},
        ]
        added, skipped, rejected = _fixture.run(existing, rows)
        self.assertEqual(_fixture.added_pairs(added), [("Nowy 0", new[0]), ("Nowy 1", new[1]), ("Nowy 2", new[2])])
        self.assertEqual(_fixture.row_pairs(skipped), _fixture.row_pairs([rows[0], rows[2], rows[3], rows[5]]))
        self.assertEqual(rejected, [])

    def test_an_invalid_row_does_not_hide_a_later_valid_one(self):
        nip = _fixture.valid_nips(1, seed=304)[0]
        rows = [
            {"name": "Literówka", "nip": _fixture.wrong_check_digit(nip)},
            {"name": "Za krótki", "nip": nip[:9]},
            {"name": "Poprawny", "nip": _fixture.fmt(nip, 3)},
        ]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(_fixture.added_pairs(added), [("Poprawny", nip)])
        self.assertEqual(skipped, [])
        self.assertEqual(_fixture.row_pairs(_fixture.rejected_rows(rejected)), _fixture.row_pairs(rows[:2]))


if __name__ == "__main__":
    unittest.main()

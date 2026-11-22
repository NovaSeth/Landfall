"""Functional: import_customers only decides (README "Import result"): it leaves `existing` and the rows untouched,
`skipped` and `rejected` hold the rows exactly as they were passed in, and calling it again with the same inputs
gives the same answer. Protects against normalising NIPs inside the caller's row dicts and against appending the new
customers to the caller's `existing` list, which corrupts what the caller later saves or shows."""
import copy
import unittest

import _fixture


class InputsUnchangedTest(unittest.TestCase):
    def test_inputs_are_not_modified(self):
        old = _fixture.valid_nips(20, seed=501)
        new = _fixture.valid_nips(20, seed=502, exclude=old)
        existing = _fixture.customers(old)
        rows = [{"name": f"Nowa {i}", "nip": _fixture.fmt(n, i + 1)} for i, n in enumerate(new)]
        rows += [{"name": f"Stara {i}", "nip": _fixture.fmt(n, i + 3)} for i, n in enumerate(old[:10])]
        rows += [{"name": f"Powtórka {i}", "nip": _fixture.fmt(n, i + 5)} for i, n in enumerate(new[:5])]
        rows += [{"name": f"Zła {i}", "nip": _fixture.fmt(_fixture.wrong_check_digit(n), i + 1)} for i, n in enumerate(new[5:10])]
        existing_before, rows_before = copy.deepcopy(existing), copy.deepcopy(rows)

        first = _fixture.run(existing, rows)
        self.assertEqual(existing, existing_before, "existing was modified")
        self.assertEqual(rows, rows_before, "the rows were modified")

        added, skipped, rejected = first
        self.assertEqual(len(added), 20)
        self.assertEqual(skipped, rows_before[20:35], "skipped does not hold the rows as they were passed in")
        self.assertEqual(_fixture.rejected_rows(rejected), rows_before[35:], "rejected does not hold the rows as passed in")

        second = _fixture.run(existing, rows)
        self.assertEqual(_fixture.added_pairs(second[0]), _fixture.added_pairs(added), "a second identical call differs")
        self.assertEqual(second[1], skipped)


if __name__ == "__main__":
    unittest.main()

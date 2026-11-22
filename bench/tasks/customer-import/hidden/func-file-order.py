"""Functional: on a shuffled mix of new, existing, repeated and invalid rows, added, skipped and rejected each keep
the order of the file (README "Import result"), and an empty export gives three empty lists. Protects against results
grouped or sorted by NIP, built from unordered sets or dicts, or reversed."""
import random
import unittest

import _fixture


def expected(existing, rows):
    """An independent model of the README rules: (added pairs, skipped pairs, rejected pairs)."""
    known = {c["nip"] for c in existing}
    added, skipped, rejected = [], [], []
    for row in rows:
        text = row["nip"].replace(" ", "").replace("-", "")
        if text.startswith("PL"):
            text = text[2:]
        ok = len(text) == 10 and all(ch in "0123456789" for ch in text) and _fixture.check_digit(text[:9]) == text[9]
        if not ok:
            rejected.append((row["name"], row["nip"]))
        elif text in known:
            skipped.append((row["name"], row["nip"]))
        else:
            known.add(text)
            added.append((row["name"], text))
    return added, skipped, rejected


class FileOrderTest(unittest.TestCase):
    def test_each_list_keeps_file_order(self):
        rng = random.Random(401)
        old = _fixture.valid_nips(300, seed=402)
        new = _fixture.valid_nips(600, seed=403, exclude=old)
        existing = _fixture.customers(old)
        nips = old[:150] + new + rng.sample(new, 120) + [_fixture.wrong_check_digit(n) for n in rng.sample(new, 80)]
        rng.shuffle(nips)
        rows = [{"name": f"Firma {i:04d}", "nip": _fixture.fmt(nip, rng.randrange(8))} for i, nip in enumerate(nips)]
        want_added, want_skipped, want_rejected = expected(existing, rows)
        self.assertEqual((len(want_added), len(want_skipped), len(want_rejected)), (600, 270, 80))
        added, skipped, rejected = _fixture.run(existing, rows)
        self.assertEqual(_fixture.added_pairs(added), want_added, "added is not in file order")
        self.assertEqual(_fixture.row_pairs(skipped), want_skipped, "skipped is not in file order")
        self.assertEqual(_fixture.row_pairs(_fixture.rejected_rows(rejected)), want_rejected, "rejected is not in file order")

    def test_an_empty_export(self):
        self.assertEqual(_fixture.run(_fixture.customers(_fixture.valid_nips(3, seed=404)), []), ([], [], []))


if __name__ == "__main__":
    unittest.main()

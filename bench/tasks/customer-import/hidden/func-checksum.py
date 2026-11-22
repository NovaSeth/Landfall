"""Functional: the NIP checksum (README "NIP": weights 6, 5, 7, 2, 3, 4, 5, 6, 7, sum modulo 11 equals the tenth
digit, remainder 10 invalid) decides between added and rejected, and every rejected row carries a reason.
Protects against a missing or wrong checksum, wrong weights, and accepting nine digits whose remainder is 10."""
import unittest

import _fixture


class ChecksumTest(unittest.TestCase):
    def test_valid_numbers_are_added(self):
        nips = ["1234563218", "5250001233", "7772901126"] + _fixture.valid_nips(60, seed=201)
        rows = [{"name": f"Firma {i}", "nip": nip} for i, nip in enumerate(nips)]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(_fixture.rejected_rows(rejected), [], "a NIP with a correct checksum was rejected")
        self.assertEqual(_fixture.added_pairs(added), _fixture.row_pairs(rows))

    def test_a_wrong_check_digit_is_rejected_with_a_reason(self):
        nips = [_fixture.wrong_check_digit(n) for n in ["1234563218", "5250001233"] + _fixture.valid_nips(60, seed=202)]
        rows = [{"name": f"Firma {i}", "nip": _fixture.fmt(nip, i)} for i, nip in enumerate(nips)]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(added, [], "a NIP with a wrong check digit was added")
        self.assertEqual(skipped, [])
        self.assertEqual(_fixture.row_pairs(_fixture.rejected_rows(rejected)), _fixture.row_pairs(rows))

    def test_remainder_ten_is_never_valid(self):
        rows = []
        for seed in range(203, 208):
            nine = _fixture.remainder_ten_nip(seed)
            rows += [{"name": f"Firma {nine}{d}", "nip": f"{nine}{d}"} for d in "0123456789"]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(added, [], "a NIP whose weighted sum leaves remainder 10 was added")
        self.assertEqual(_fixture.row_pairs(_fixture.rejected_rows(rejected)), _fixture.row_pairs(rows))

    def test_one_digit_changed_anywhere_is_rejected(self):
        nip = "1234563218"
        typos = sorted({nip[:i] + str((int(nip[i]) + 1) % 10) + nip[i + 1:] for i in range(10)})
        typos = [t for t in typos if _fixture.check_digit(t[:9]) != t[9]]
        self.assertGreaterEqual(len(typos), 9)
        rows = [{"name": t, "nip": t} for t in typos]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(added, [], "a NIP with a typo was added")
        self.assertEqual(len(_fixture.rejected_rows(rejected)), len(rows))


if __name__ == "__main__":
    unittest.main()

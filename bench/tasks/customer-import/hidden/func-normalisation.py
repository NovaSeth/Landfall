"""Functional: NIPs written with spaces, hyphens or a PL prefix are normalised to ten digits (README "NIP"), match
existing customers in their normalised form, and anything else (other characters, other country prefixes, wrong
length, empty) is rejected. Protects against comparing raw NIP text, storing unnormalised NIPs, or stripping every
non-digit so that foreign or garbled numbers slip in."""
import unittest

import _fixture


class NormalisationTest(unittest.TestCase):
    def test_every_documented_spelling_is_one_new_customer_with_ten_digits(self):
        nips = _fixture.valid_nips(len(_fixture.FORMATS), seed=101)
        rows = [{"name": f"Firma {i}", "nip": _fixture.fmt(nip, i)} for i, nip in enumerate(nips)]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(_fixture.rejected_rows(rejected), [], "a documented spelling was rejected")
        self.assertEqual(skipped, [])
        self.assertEqual(_fixture.added_pairs(added), [(f"Firma {i}", nip) for i, nip in enumerate(nips)])

    def test_spellings_match_existing_customers_in_normalised_form(self):
        nips = _fixture.valid_nips(len(_fixture.FORMATS), seed=102)
        existing = _fixture.customers(nips)
        rows = [{"name": f"Stara firma {i}", "nip": _fixture.fmt(nip, i)} for i, nip in enumerate(nips)]
        added, skipped, rejected = _fixture.run(existing, rows)
        self.assertEqual(added, [], "a customer we already have was added again")
        self.assertEqual(_fixture.rejected_rows(rejected), [])
        self.assertEqual(_fixture.row_pairs(skipped), _fixture.row_pairs(rows))

    def test_other_characters_and_lengths_are_rejected(self):
        nip = "5250001233"  # valid
        bad = [
            "DE5250001233",
            "DE 525-000-12-33",
            "525.000.12.33",
            "525/000/12/33",
            "525_000_12_33",
            "52500O1233",
            "525000123",
            "52500012334",
            "PL52500012334",
            "",
            "PL",
            "--- ---",
        ]
        rows = [{"name": "Dobra firma", "nip": nip}] + [{"name": f"Zła firma {i}", "nip": n} for i, n in enumerate(bad)]
        added, skipped, rejected = _fixture.run([], rows)
        self.assertEqual(_fixture.added_pairs(added), [("Dobra firma", nip)])
        self.assertEqual(skipped, [])
        self.assertEqual(_fixture.row_pairs(_fixture.rejected_rows(rejected)), _fixture.row_pairs(rows[1:]))


if __name__ == "__main__":
    unittest.main()

import copy
import time
import unittest

from importer import import_customers, parse_nip


def customer(id_, nip):
    return {"id": id_, "name": f"Klient {id_}", "nip": nip}


class ParseNipTest(unittest.TestCase):
    def test_documented_spellings_normalise_to_ten_digits(self):
        for text in ("5250001233", "525-000-12-33", "525 000 12 33", "PL5250001233", "PL 525-000-12-33", "pl5250001233"):
            self.assertEqual(parse_nip(text), ("5250001233", None), text)

    def test_invalid_numbers_come_with_a_reason(self):
        for text in ("", "PL", "525000123", "52500012334", "DE5250001233", "525.000.12.33", "52500O1233",
                     "5250001234", "1234567890", None):
            nip, reason = parse_nip(text)
            self.assertIsNone(nip, text)
            self.assertTrue(reason, text)

    def test_remainder_ten_is_invalid_whatever_the_last_digit(self):
        # 900000000: 9 * 6 = 54, and 54 % 11 = 10.
        for last in "0123456789":
            self.assertIsNone(parse_nip("900000000" + last)[0])


class ImportCustomersTest(unittest.TestCase):
    def test_new_existing_repeated_and_invalid_rows_in_file_order(self):
        existing = [customer(1, "1234563218")]
        rows = [
            {"name": "Nowa A", "nip": "PL 525-000-12-33"},
            {"name": "Zła", "nip": "5250001234"},
            {"name": "Stara", "nip": "123-456-32-18"},
            {"name": "Nowa B", "nip": "7772901126"},
            {"name": "Nowa A raz jeszcze", "nip": "5250001233"},
        ]
        added, skipped, rejected = import_customers(existing, rows)
        self.assertEqual(added, [{"name": "Nowa A", "nip": "5250001233"}, {"name": "Nowa B", "nip": "7772901126"}])
        self.assertEqual(skipped, [rows[2], rows[4]])
        self.assertEqual([row for row, _ in rejected], [rows[1]])
        self.assertTrue(rejected[0][1])

    def test_inputs_are_left_untouched(self):
        existing = [customer(1, "1234563218")]
        rows = [{"name": "Nowa", "nip": "525-000-12-33"}, {"name": "Stara", "nip": "PL1234563218"}]
        before = copy.deepcopy((existing, rows))
        import_customers(existing, rows)
        self.assertEqual((existing, rows), before)

    def test_empty_export(self):
        self.assertEqual(import_customers([customer(1, "1234563218")], []), ([], [], []))

    def test_large_export_runs_in_linear_time(self):
        nips = []
        n = 100000000
        while len(nips) < 120_000:
            n += 1
            nine = str(n)
            remainder = sum(int(d) * w for d, w in zip(nine, (6, 5, 7, 2, 3, 4, 5, 6, 7))) % 11
            if remainder != 10:
                nips.append(nine + str(remainder))
        existing = [customer(i, nip) for i, nip in enumerate(nips[:60_000])]
        rows = [{"name": "Firma", "nip": nip} for nip in nips[30_000:]]
        started = time.perf_counter()
        added, skipped, rejected = import_customers(existing, rows)
        self.assertLess(time.perf_counter() - started, 5)
        self.assertEqual((len(added), len(skipped), len(rejected)), (60_000, 30_000, 0))


if __name__ == "__main__":
    unittest.main()

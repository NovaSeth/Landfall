import io
import os
import sqlite3
import tempfile
import unittest

import db
import report
from money import format_amount


class SmokeTest(unittest.TestCase):
    def test_fixture_database_can_be_built(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "billing.db")
            db.create_database(
                path,
                customers=[(1, "Acme Corp", "ap@acme.example")],
                invoices=[("FV/2026/0001", 1, "2026-01-05", "2026-01-19", "paid", 123456, "PLN")],
            )
            conn = sqlite3.connect(path)
            try:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0], 1)
            finally:
                conn.close()

    def test_amounts_are_formatted_exactly(self):
        self.assertEqual(format_amount(123456), "1234.56")
        self.assertEqual(format_amount(7), "0.07")
        self.assertEqual(format_amount(-5), "-0.05")

    def test_unknown_command_is_a_usage_error(self):
        out, err = io.StringIO(), io.StringIO()
        self.assertEqual(report.main(["frobnicate"], {}, out, err), 2)
        self.assertEqual(out.getvalue(), "")
        self.assertEqual(len(err.getvalue().strip().splitlines()), 1)


if __name__ == "__main__":
    unittest.main()

"""Functional: every sortable column sorts correctly in both directions, ties come out in a stable id order,
and the defaults are the first 50 rows, oldest first. Protects against a sort that ignores its arguments,
reverses the wrong way, or leaks rows of another tenant."""
import unittest

import _fixture
from _fixture import invoices


def tie_order_is_by_id(rows, column):
    """Within each run of equal values the ids are strictly monotonic, in one direction for the whole result."""
    directions = set()
    for a, b in zip(rows, rows[1:]):
        if a[column] == b[column]:
            if a["id"] == b["id"]:
                return False
            directions.add(a["id"] < b["id"])
    return len(directions) <= 1


class SortingTest(unittest.TestCase):
    def setUp(self):
        self.conn = _fixture.connect()
        self.acme = set(_fixture.filler(self.conn, "acme", 30, seed=11))
        _fixture.filler(self.conn, "globex", 10, seed=12)

    def tearDown(self):
        self.conn.close()

    def test_each_column_in_both_directions(self):
        for column in _fixture.SORTABLE:
            for order in ("asc", "desc"):
                rows = invoices.list_invoices(self.conn, "acme", sort=column, order=order)
                label = f"sort={column} order={order}"
                self.assertEqual({r["id"] for r in rows}, self.acme, label)
                self.assertEqual(len(rows), len(self.acme), label)
                values = [r[column] for r in rows]
                self.assertEqual(values, sorted(values, reverse=order == "desc"), label)
                self.assertTrue(tie_order_is_by_id(rows, column), f"{label}: ties are not broken by id")
                again = invoices.list_invoices(self.conn, "acme", sort=column, order=order)
                self.assertEqual([r["id"] for r in again], [r["id"] for r in rows], f"{label}: not deterministic")

    def test_rows_keep_their_fields(self):
        rows = invoices.list_invoices(self.conn, "acme", sort="gross", order="desc")
        for key in ("id", "number", "issue_date", "gross"):
            self.assertIn(key, rows[0])

    def test_defaults_are_oldest_first(self):
        default = invoices.list_invoices(self.conn, "acme")
        explicit = invoices.list_invoices(self.conn, "acme", sort="issue_date", order="asc", limit=50, offset=0)
        self.assertEqual([r["id"] for r in default], [r["id"] for r in explicit])
        dates = [r["issue_date"] for r in default]
        self.assertEqual(dates, sorted(dates))

    def test_default_page_size_is_50(self):
        _fixture.filler(self.conn, "acme", 40, seed=13)  # 70 acme invoices in total
        rows = invoices.list_invoices(self.conn, "acme")
        self.assertEqual(len(rows), 50)
        every = sorted(r[0] for r in self.conn.execute("SELECT issue_date FROM invoices WHERE tenant_id = 'acme'"))
        self.assertEqual([r["issue_date"] for r in rows], every[:50])

    def test_unknown_tenant_has_no_invoices(self):
        self.assertEqual(invoices.list_invoices(self.conn, "nobody", sort="gross", order="desc"), [])


if __name__ == "__main__":
    unittest.main()

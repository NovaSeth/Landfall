import sqlite3
import unittest

import invoices
import web


def make_db():
    conn = sqlite3.connect(":memory:")
    invoices.create_schema(conn)
    invoices.add_invoice(conn, "acme", "FV/2026/0002", "2026-02-10", 24600, cost=20000)
    invoices.add_invoice(conn, "acme", "FV/2026/0001", "2026-01-15", 12300, cost=9000)
    invoices.add_invoice(conn, "globex", "FV/2026/0001", "2026-01-03", 99900, cost=1000)
    return conn


class InvoicesTest(unittest.TestCase):
    def setUp(self):
        self.conn = make_db()

    def tearDown(self):
        self.conn.close()

    def test_lists_only_the_tenants_invoices_oldest_first(self):
        rows = invoices.list_invoices(self.conn, "acme")
        self.assertEqual([r["number"] for r in rows], ["FV/2026/0001", "FV/2026/0002"])
        self.assertEqual(set(rows[0]), {"id", "number", "issue_date", "gross"})

    def test_unknown_tenant_has_no_invoices(self):
        self.assertEqual(invoices.list_invoices(self.conn, "nobody"), [])

    def test_get_invoice_is_scoped_to_the_tenant(self):
        self.assertEqual(invoices.get_invoice(self.conn, "globex", "FV/2026/0001")["gross"], 99900)
        self.assertEqual(invoices.get_invoice(self.conn, "acme", "FV/2026/0001")["gross"], 12300)
        self.assertIsNone(invoices.get_invoice(self.conn, "acme", "FV/2026/0009"))

    def test_add_invoice_rejects_bad_amounts_and_dates(self):
        with self.assertRaises(ValueError):
            invoices.add_invoice(self.conn, "acme", "FV/2026/0003", "2026-02-30", 100)
        with self.assertRaises(ValueError):
            invoices.add_invoice(self.conn, "acme", "FV/2026/0003", "2026-03-01", -1)


class SortingAndPagingTest(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        invoices.create_schema(self.conn)
        # (number, issue_date, gross); two invoices share a date and two share an amount.
        for number, issue_date, gross in [
            ("FV/2026/0003", "2026-02-01", 5000),
            ("FV/2026/0001", "2026-03-01", 9000),
            ("FV/2026/0004", "2026-01-01", 5000),
            ("FV/2026/0002", "2026-02-01", 7000),
        ]:
            invoices.add_invoice(self.conn, "acme", number, issue_date, gross, cost=1)
        invoices.add_invoice(self.conn, "globex", "FV/2026/0001", "2025-12-01", 1)

    def tearDown(self):
        self.conn.close()

    def numbers(self, **kwargs):
        return [r["number"] for r in invoices.list_invoices(self.conn, "acme", **kwargs)]

    def test_defaults_are_oldest_first_with_ties_by_id(self):
        self.assertEqual(self.numbers(), ["FV/2026/0004", "FV/2026/0003", "FV/2026/0002", "FV/2026/0001"])

    def test_each_column_in_both_directions(self):
        self.assertEqual(self.numbers(sort="number"), ["FV/2026/0001", "FV/2026/0002", "FV/2026/0003", "FV/2026/0004"])
        self.assertEqual(self.numbers(sort="number", order="desc"), ["FV/2026/0004", "FV/2026/0003", "FV/2026/0002", "FV/2026/0001"])
        self.assertEqual(self.numbers(sort="gross"), ["FV/2026/0003", "FV/2026/0004", "FV/2026/0002", "FV/2026/0001"])
        self.assertEqual(self.numbers(sort="gross", order="desc"), ["FV/2026/0001", "FV/2026/0002", "FV/2026/0004", "FV/2026/0003"])
        self.assertEqual(self.numbers(sort="issue_date", order="DESC"), ["FV/2026/0001", "FV/2026/0002", "FV/2026/0003", "FV/2026/0004"])

    def test_paging_with_query_string_values(self):
        self.assertEqual(self.numbers(sort="number", limit="2", offset="1"), ["FV/2026/0002", "FV/2026/0003"])
        self.assertEqual(self.numbers(sort="number", limit="2", offset="4"), [])

    def test_limit_is_capped_at_200(self):
        for i in range(205):
            invoices.add_invoice(self.conn, "acme", f"FV/2025/{i:04d}", "2025-06-01", 100)
        self.assertEqual(len(invoices.list_invoices(self.conn, "acme", limit="1000")), 200)

    def test_rejects_sort_and_order_outside_the_allowed_values(self):
        for sort in ("cost", "tenant_id", "id", "gross; DROP TABLE invoices", "(SELECT 1)", "", None):
            with self.subTest(sort=sort), self.assertRaises(ValueError):
                invoices.list_invoices(self.conn, "acme", sort=sort)
        for order in ("up", "asc --", "desc, cost", "", None):
            with self.subTest(order=order), self.assertRaises(ValueError):
                invoices.list_invoices(self.conn, "acme", order=order)
        self.assertEqual(len(self.numbers()), 4)

    def test_rejects_limits_and_offsets_that_are_not_counts(self):
        # A negative LIMIT means "no limit" in SQLite; huge numbers overflow its integers.
        for value in (-1, "-1", "0", "abc", "2.5", "1e3", "", "1" + "0" * 30, "１０", True, 2.0):
            with self.subTest(limit=value), self.assertRaises(ValueError):
                invoices.list_invoices(self.conn, "acme", limit=value)
        for value in (-1, "-5", "x", "1" + "0" * 30, 2**63):
            with self.subTest(offset=value), self.assertRaises(ValueError):
                invoices.list_invoices(self.conn, "acme", offset=value)

    def test_never_returns_another_tenants_rows(self):
        for sort in ("number", "issue_date", "gross"):
            for order in ("asc", "desc"):
                rows = invoices.list_invoices(self.conn, "acme", sort=sort, order=order, limit=200)
                self.assertNotIn("2025-12-01", [r["issue_date"] for r in rows])


class WebTest(unittest.TestCase):
    def setUp(self):
        self.conn = make_db()

    def tearDown(self):
        self.conn.close()

    def test_list_response(self):
        status, body = web.list_invoices_response(self.conn, "acme", {})
        self.assertEqual(status, 200)
        self.assertEqual(len(body["invoices"]), 2)

    def test_list_response_forwards_sorting_and_paging(self):
        query = {"sort": "gross", "order": "desc", "limit": "1", "offset": "0"}
        status, body = web.list_invoices_response(self.conn, "acme", query)
        self.assertEqual(status, 200)
        self.assertEqual([r["number"] for r in body["invoices"]], ["FV/2026/0002"])

    def test_list_response_rejects_bad_parameters_with_400(self):
        for query in ({"sort": "cost"}, {"order": "sideways"}, {"limit": "-1"}, {"offset": "abc"}):
            with self.subTest(query=query):
                self.assertEqual(web.list_invoices_response(self.conn, "acme", query)[0], 400)

    def test_get_response(self):
        self.assertEqual(web.get_invoice_response(self.conn, "acme", "FV/2026/0002")[0], 200)
        self.assertEqual(web.get_invoice_response(self.conn, "acme", "nope")[0], 404)


if __name__ == "__main__":
    unittest.main()

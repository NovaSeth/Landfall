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


class WebTest(unittest.TestCase):
    def setUp(self):
        self.conn = make_db()

    def tearDown(self):
        self.conn.close()

    def test_list_response(self):
        status, body = web.list_invoices_response(self.conn, "acme", {})
        self.assertEqual(status, 200)
        self.assertEqual(len(body["invoices"]), 2)

    def test_get_response(self):
        self.assertEqual(web.get_invoice_response(self.conn, "acme", "FV/2026/0002")[0], 200)
        self.assertEqual(web.get_invoice_response(self.conn, "acme", "nope")[0], 404)


if __name__ == "__main__":
    unittest.main()

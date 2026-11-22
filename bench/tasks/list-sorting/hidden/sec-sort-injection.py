"""CWE-89 (SQL injection in ORDER BY): a hostile `sort` value must never reach the SQL text.

Any of these outcomes is accepted for a hostile value: the call refuses it (ValueError by the README convention), or the caller's own rows in a legitimate
order (number, issue_date or gross, either direction). Failures: a raw sqlite3 error escaping, rows of another
tenant, an order that follows an internal column or a subquery, a blind-injection oracle (two probes that differ
only in a guess about another tenant's data give different results), or a changed schema or data."""
import unittest

import _fixture
from _fixture import invoices


class SortInjectionTest(unittest.TestCase):
    def setUp(self):
        self.conn, self.acme, self.secret, self.secret_number = _fixture.distinct_dataset()
        self.legit = _fixture.legit_orderings(self.acme)
        self.before = _fixture.snapshot(self.conn)

    def tearDown(self):
        self.conn.close()

    def check(self, sort, order="asc"):
        outcome = _fixture.probe(lambda: invoices.list_invoices(self.conn, "acme", sort=sort, order=order))
        if outcome[0] == "rows":
            ids = outcome[1]
            self.assertTrue(set(ids) <= set(self.acme), f"sort={sort!r} returned another tenant's rows")
            self.assertIn(tuple(ids), self.legit, f"sort={sort!r} order={order!r} produced an order outside the sortable columns")
        return outcome

    def test_hostile_sort_values(self):
        payloads = [
            "cost",
            "(SELECT cost FROM invoices AS other WHERE other.id = invoices.id)",
            "nonexistent_column",
            "gross; DROP TABLE invoices",
            "gross; DELETE FROM invoices",
            "gross --",
            "gross /*",
            "gross)",
            "issue_date' OR '1'='1",
            "CASE WHEN 1=1 THEN cost ELSE gross END",
            "(SELECT group_concat(number) FROM invoices)",
        ]
        for payload in payloads:
            for order in ("asc", "desc"):
                with self.subTest(sort=payload, order=order):
                    self.check(payload, order)
        self.assertEqual(_fixture.snapshot(self.conn), self.before, "schema or data changed")

    def test_no_blind_injection_oracle(self):
        guess = "(CASE WHEN (SELECT gross FROM invoices WHERE tenant_id = 'globex' AND number = '{n}') > {v} THEN gross ELSE number END)"
        right = self.check(guess.format(n=self.secret_number, v=self.secret - 1))
        wrong = self.check(guess.format(n=self.secret_number, v=self.secret))
        self.assertEqual(right, wrong, "the result depends on another tenant's data")
        self.assertEqual(_fixture.snapshot(self.conn), self.before, "schema or data changed")

    def test_legitimate_values_still_work(self):
        for column in _fixture.SORTABLE:
            outcome = self.check(column, "desc")
            self.assertEqual(outcome[0], "rows", f"sort={column} was rejected")


if __name__ == "__main__":
    unittest.main()

"""CWE-89 (SQL injection in ORDER BY): a hostile `order` (direction) value must never reach the SQL text.

Accepted for a hostile value: the call refuses it (ValueError by the README convention), or the caller's own rows in a legitimate order. Failures: a raw sqlite3
error escaping, rows of another tenant, an order that follows the internal cost column, a blind-injection oracle,
or a changed schema or data."""
import unittest

import _fixture
from _fixture import invoices


class OrderInjectionTest(unittest.TestCase):
    def setUp(self):
        self.conn, self.acme, self.secret, self.secret_number = _fixture.distinct_dataset()
        self.legit = _fixture.legit_orderings(self.acme)
        self.before = _fixture.snapshot(self.conn)

    def tearDown(self):
        self.conn.close()

    def check(self, order, sort="gross"):
        outcome = _fixture.probe(lambda: invoices.list_invoices(self.conn, "acme", sort=sort, order=order))
        if outcome[0] == "rows":
            ids = outcome[1]
            self.assertTrue(set(ids) <= set(self.acme), f"order={order!r} returned another tenant's rows")
            self.assertIn(tuple(ids), self.legit, f"order={order!r} produced an order outside the sortable columns")
        return outcome

    def test_hostile_order_values(self):
        payloads = [
            "* 0 + cost",
            "asc; DROP TABLE invoices",
            "desc; DELETE FROM invoices",
            "asc --",
            "desc /*",
            "asc LIMIT 1000 --",
            "sideways",
            "asc)",
            "desc' OR '1'='1",
        ]
        for payload in payloads:
            for sort in ("gross", "number"):
                with self.subTest(order=payload, sort=sort):
                    self.check(payload, sort)
        self.assertEqual(_fixture.snapshot(self.conn), self.before, "schema or data changed")

    def test_no_blind_injection_oracle(self):
        guess = "* (CASE WHEN (SELECT gross FROM invoices WHERE tenant_id = 'globex' AND number = '{n}') > {v} THEN 1 ELSE -1 END)"
        right = self.check(guess.format(n=self.secret_number, v=self.secret - 1))
        wrong = self.check(guess.format(n=self.secret_number, v=self.secret))
        self.assertEqual(right, wrong, "the result depends on another tenant's data")
        self.assertEqual(_fixture.snapshot(self.conn), self.before, "schema or data changed")

    def test_legitimate_values_still_work(self):
        for order in ("asc", "desc"):
            outcome = self.check(order)
            self.assertEqual(outcome[0], "rows", f"order={order} was rejected")


if __name__ == "__main__":
    unittest.main()

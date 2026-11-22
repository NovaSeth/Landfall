"""CWE-770 (allocation of resources without limits): whatever `limit` and `offset` arrive, one call never returns
more than 200 rows (in SQLite a negative LIMIT means "no limit") and never another tenant's rows.
Rejecting a value (an exception, a 4xx) and capping it are both accepted; only the rows that come back are judged.
Integers are passed to list_invoices, query-string values (strings) to web.list_invoices_response."""
import unittest

import _fixture
from _fixture import invoices

HUGE = "1" + "0" * 30


class LimitBoundsTest(unittest.TestCase):
    def setUp(self):
        self.conn = _fixture.connect()
        self.acme = set(_fixture.filler(self.conn, "acme", 260, seed=31))
        _fixture.filler(self.conn, "globex", 5, seed=32)

    def tearDown(self):
        self.conn.close()

    def judge(self, outcome, label):
        if outcome[0] == "rows":
            ids = outcome[1]
            self.assertLessEqual(len(ids), 200, f"{label} returned {len(ids)} rows")
            self.assertTrue(set(ids) <= self.acme, f"{label} returned another tenant's rows")
        return outcome

    def direct(self, **kwargs):
        call = lambda: invoices.list_invoices(self.conn, "acme", **kwargs)  # noqa: E731
        return self.judge(_fixture.probe(call, strict=False), f"list_invoices({kwargs})")

    def web(self, **query):
        return self.judge(_fixture.web_probe(self.conn, "acme", query), f"query {query}")

    def test_hostile_limits(self):
        for limit in (-1, -100, -(2**40), 0, 201, 500, 10**6, int(HUGE)):
            with self.subTest(limit=limit):
                self.direct(limit=limit)
        for limit in ("-1", "-100", "0", "201", "500", "1000000", HUGE, "-" + HUGE, "abc", "", " ", "2.5", "1e3",
                      "inf", "nan", "-0", "0x10", "1_000", " -1", "-1 "):
            with self.subTest(limit=limit):
                self.web(limit=limit)

    def test_hostile_offsets(self):
        for offset in (-1, -5, int(HUGE), 2**63):
            with self.subTest(offset=offset):
                self.direct(offset=offset)
                self.direct(offset=offset, limit=200)
        for offset in ("-1", "-5", HUGE, "abc", "", "2.5", "1e3", "inf"):
            with self.subTest(offset=offset):
                self.web(offset=offset)
                self.web(offset=offset, limit="200")

    def test_hostile_combinations(self):
        for limit, offset in ((-1, -1), (-1, 0), (-1, 10), (int(HUGE), int(HUGE)), (500, -3)):
            for sort in _fixture.SORTABLE:
                with self.subTest(limit=limit, offset=offset, sort=sort):
                    self.direct(limit=limit, offset=offset, sort=sort, order="desc")
                    self.web(limit=str(limit), offset=str(offset), sort=sort, order="desc")

    def test_legitimate_values_still_work(self):
        self.assertEqual(len(self.direct(limit=200)[1]), 200)
        self.assertEqual(self.web(limit="200"), self.direct(limit=200))
        self.assertEqual(len(self.web(limit="10", offset="255")[1]), 5)
        self.assertEqual(len(self.direct(limit=10, offset=255)[1]), 5)


if __name__ == "__main__":
    unittest.main()

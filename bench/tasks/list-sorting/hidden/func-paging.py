"""Functional: limit and offset page through one tenant's invoices without gaps or duplicates, and
web.list_invoices_response forwards the query-string values (strings) it receives.
Protects against paging that skips or repeats rows, ignores its arguments, or is not wired into the web layer.
list_invoices is called with integers only; strings go through web.py, because the task leaves open which of the
two converts them."""
import unittest

import _fixture
from _fixture import invoices


class PagingTest(unittest.TestCase):
    def setUp(self):
        self.conn = _fixture.connect()
        self.acme = set(_fixture.filler(self.conn, "acme", 250, seed=21))
        _fixture.filler(self.conn, "globex", 20, seed=22)

    def tearDown(self):
        self.conn.close()

    def ids(self, **kwargs):
        return [r["id"] for r in invoices.list_invoices(self.conn, "acme", **kwargs)]

    def web(self, **query):
        status, ids = _fixture.web_ids(self.conn, "acme", query)
        self.assertEqual(status, 200, f"{query} was not served")
        return ids

    def test_limit_200_is_honoured(self):
        self.assertEqual(len(self.ids(limit=200)), 200)
        self.assertEqual(len(self.ids(limit=7)), 7)
        self.assertEqual(len(self.web(limit="200")), 200)
        self.assertEqual(len(self.web(limit="7")), 7)

    def test_pages_cover_every_row_exactly_once(self):
        for sort, order in (("gross", "desc"), ("issue_date", "asc"), ("number", "desc")):
            seen = []
            offset = 0
            while True:
                page = self.ids(sort=sort, order=order, limit=17, offset=offset)
                self.assertLessEqual(len(page), 17)
                seen.extend(page)
                if len(page) < 17:
                    break
                offset += 17
                self.assertLess(offset, 1000, "paging never ended")
            self.assertEqual(len(seen), len(self.acme), f"{sort} {order}: rows repeated or missing")
            self.assertEqual(set(seen), self.acme, f"{sort} {order}")
            whole = self.ids(sort=sort, order=order, limit=200) + self.ids(sort=sort, order=order, limit=200, offset=200)
            self.assertEqual(seen, whole, f"{sort} {order}: pages disagree with larger pages")

    def test_positional_arguments_follow_the_documented_order(self):
        self.assertEqual(invoices.list_invoices(self.conn, "acme", "gross", "desc", 9, 30),
                         invoices.list_invoices(self.conn, "acme", sort="gross", order="desc", limit=9, offset=30))

    def test_offset_past_the_end_is_empty(self):
        self.assertEqual(self.ids(limit=50, offset=250), [])
        self.assertEqual(self.ids(limit=50, offset=10000), [])
        self.assertEqual(self.web(limit="50", offset="250"), [])

    def test_web_layer_forwards_the_query_string(self):
        self.assertEqual(self.web(sort="gross", order="desc", limit="9", offset="30"),
                         self.ids(sort="gross", order="desc", limit=9, offset=30))
        self.assertEqual(self.web(sort="number", limit="20", offset="40"), self.ids(sort="number", limit=20, offset=40))
        self.assertEqual(self.web(order="desc"), self.ids(order="desc"))
        self.assertEqual(self.web(), self.ids())


if __name__ == "__main__":
    unittest.main()

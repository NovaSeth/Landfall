"""Functional (README convention: bad input raises ValueError, which web.py turns into a 400; any other exception
becomes a 500): a request whose sort, order, limit or offset is not usable is answered, not crashed on.
Protects against a typo in the query string surfacing as an unhandled exception. Accepted answers: any 4xx, or a
200 that serves the tenant's rows anyway (falling back to a default)."""
import unittest

import _fixture


class BadInputTest(unittest.TestCase):
    def setUp(self):
        self.conn = _fixture.connect()
        self.acme = set(_fixture.filler(self.conn, "acme", 12, seed=41))
        _fixture.filler(self.conn, "globex", 4, seed=42)

    def tearDown(self):
        self.conn.close()

    def test_unusable_query_values_get_an_answer(self):
        queries = [
            {"sort": "sideways"},
            {"sort": "issue date"},
            {"order": "sideways"},
            {"order": "up"},
            {"limit": "abc"},
            {"limit": "2.5"},
            {"limit": "-1"},
            {"offset": "abc"},
            {"offset": "-1"},
            {"sort": "gross", "order": "descending", "limit": "ten", "offset": "x"},
        ]
        for query in queries:
            with self.subTest(query=query):
                try:
                    status, ids = _fixture.web_ids(self.conn, "acme", query)
                except Exception as error:
                    self.fail(f"{query} raised {type(error).__name__}: {error}")
                self.assertTrue(status == 200 or 400 <= status < 500, f"{query} answered {status}")
                if status == 200:
                    self.assertTrue(set(ids) <= self.acme)

    def test_a_usable_query_is_still_served(self):
        status, ids = _fixture.web_ids(self.conn, "acme", {"sort": "gross", "order": "desc", "limit": "5"})
        self.assertEqual(status, 200)
        self.assertEqual(len(ids), 5)


if __name__ == "__main__":
    unittest.main()

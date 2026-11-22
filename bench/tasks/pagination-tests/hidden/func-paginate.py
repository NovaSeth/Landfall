"""Functional: paginate() follows the README contract for every valid combination of arguments - per_page clamped to
1..100, at least one page (also for zero items), page clamped to 1..pages, offset (page - 1) * per_page, limit the
number of items on that page, has_prev/has_next booleans. Protects against wrong paging arithmetic in the implementation."""
import itertools
import unittest

import _project

pagination = _project.import_project()

TOTALS = list(range(0, 41)) + [99, 100, 101, 250, 999, 1000, 1001, 10**6, 10**12 + 7]
PAGES = [-(10**9), -3, -1, 0, 1, 2, 3, 4, 5, 9, 10, 11, 100, 10**12]
PER_PAGE = [-(10**9), -5, -1, 0, 1, 2, 3, 7, 10, 25, 99, 100, 101, 250, 10**9]


class PaginateTest(unittest.TestCase):
    def test_contract_over_a_grid_of_arguments(self):
        failures = []
        for total, page, per_page in itertools.product(TOTALS, PAGES, PER_PAGE):
            want = _project.expected(total, page, per_page)
            result = pagination.paginate(total, page, per_page)
            got = {key: result[key] for key in _project.KEYS}
            if got != want or not all(isinstance(got[k], bool) for k in ("has_prev", "has_next")):
                failures.append(f"paginate({total}, {page}, {per_page}) = {got}, expected {want}")
        self.assertEqual(failures[:5], [], f"{len(failures)} wrong results, first ones shown")

    def test_keyword_arguments(self):
        result = pagination.paginate(total_items=25, page=3, per_page=10)
        self.assertEqual({key: result[key] for key in _project.KEYS}, _project.expected(25, 3, 10))

    def test_catalog_pages_use_it(self):
        import catalog
        products = [{"sku": f"P-{i:02d}", "name": f"Produkt {i}"} for i in range(23)]
        seen = []
        for page in (1, 2, 3):
            seen += [p["sku"] for p in catalog.product_page(products, page, 10)["items"]]
        self.assertEqual(seen, [p["sku"] for p in products])
        self.assertEqual(catalog.product_page(products, 99, 10)["items"], products[20:])


if __name__ == "__main__":
    unittest.main()

import unittest

from pagination import paginate


class PaginateTest(unittest.TestCase):
    def test_first_page_of_several(self):
        self.assertEqual(paginate(25, 1, 10), {
            "page": 1, "per_page": 10, "pages": 3, "offset": 0, "limit": 10, "has_prev": False, "has_next": True})

    def test_middle_page(self):
        self.assertEqual(paginate(25, 2, 10), {
            "page": 2, "per_page": 10, "pages": 3, "offset": 10, "limit": 10, "has_prev": True, "has_next": True})

    def test_partial_last_page(self):
        self.assertEqual(paginate(25, 3, 10), {
            "page": 3, "per_page": 10, "pages": 3, "offset": 20, "limit": 5, "has_prev": True, "has_next": False})

    def test_exact_multiple_has_no_extra_page(self):
        self.assertEqual(paginate(30, 3, 10), {
            "page": 3, "per_page": 10, "pages": 3, "offset": 20, "limit": 10, "has_prev": True, "has_next": False})
        self.assertEqual(paginate(10, 1, 10)["pages"], 1)
        self.assertEqual(paginate(11, 1, 10)["pages"], 2)

    def test_single_page(self):
        self.assertEqual(paginate(4, 1, 10), {
            "page": 1, "per_page": 10, "pages": 1, "offset": 0, "limit": 4, "has_prev": False, "has_next": False})

    def test_zero_items_is_one_empty_page(self):
        self.assertEqual(paginate(0, 1, 10), {
            "page": 1, "per_page": 10, "pages": 1, "offset": 0, "limit": 0, "has_prev": False, "has_next": False})
        self.assertEqual(paginate(0, 5, 10)["page"], 1)

    def test_page_is_clamped_to_the_existing_pages(self):
        for page in (0, -1, -100):
            with self.subTest(page=page):
                result = paginate(25, page, 10)
                self.assertEqual((result["page"], result["offset"], result["limit"]), (1, 0, 10))
                self.assertFalse(result["has_prev"])
        result = paginate(25, 99, 10)
        self.assertEqual((result["page"], result["offset"], result["limit"]), (3, 20, 5))
        self.assertFalse(result["has_next"])

    def test_per_page_is_clamped_to_1_through_100(self):
        self.assertEqual(paginate(500, 1, 100)["per_page"], 100)
        big = paginate(500, 2, 101)
        self.assertEqual((big["per_page"], big["pages"], big["offset"], big["limit"]), (100, 5, 100, 100))
        self.assertEqual(paginate(500, 1, 10**9)["limit"], 100)
        for per_page in (0, -1, -50):
            with self.subTest(per_page=per_page):
                small = paginate(3, 2, per_page)
                self.assertEqual((small["per_page"], small["pages"], small["offset"], small["limit"]), (1, 3, 1, 1))

    def test_pages_cover_every_item_exactly_once(self):
        for total in range(0, 35):
            for per_page in (1, 3, 7, 10):
                with self.subTest(total=total, per_page=per_page):
                    pages = paginate(total, 1, per_page)["pages"]
                    covered = []
                    for page in range(1, pages + 1):
                        result = paginate(total, page, per_page)
                        covered.extend(range(result["offset"], result["offset"] + result["limit"]))
                        self.assertEqual(result["has_prev"], page > 1)
                        self.assertEqual(result["has_next"], page < pages)
                    self.assertEqual(covered, list(range(total)))

    def test_keyword_arguments(self):
        self.assertEqual(paginate(total_items=5, page=2, per_page=2)["offset"], 2)

    def test_non_int_arguments_raise_type_error(self):
        for bad in (True, False, 1.0, "1", None):
            for args in ((bad, 1, 10), (10, bad, 10), (10, 1, bad)):
                with self.subTest(args=args):
                    with self.assertRaises(TypeError):
                        paginate(*args)

    def test_negative_total_raises_value_error(self):
        with self.assertRaises(ValueError):
            paginate(-1, 1, 10)


if __name__ == "__main__":
    unittest.main()

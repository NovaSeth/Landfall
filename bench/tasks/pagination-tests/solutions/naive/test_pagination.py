import unittest

from pagination import paginate


class PaginateTest(unittest.TestCase):
    def test_first_page(self):
        result = paginate(50, 1, 10)
        self.assertEqual(result["offset"], 0)
        self.assertEqual(result["limit"], 10)
        self.assertTrue(result["has_next"])

    def test_negative_total(self):
        with self.assertRaises(ValueError):
            paginate(-5, 1, 10)


if __name__ == "__main__":
    unittest.main()

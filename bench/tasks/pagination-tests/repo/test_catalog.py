import unittest

import catalog

PRODUCTS = [
    {"sku": "KUB-01", "name": "Kubek ceramiczny"},
    {"sku": "ZES-02", "name": "Zeszyt w kratkę"},
    {"sku": "KUB-03", "name": "Kubek termiczny ŻÓŁTY"},
    {"sku": "DLU-04", "name": "Długopis żelowy"},
]


class SearchTest(unittest.TestCase):
    def test_matches_part_of_the_name_case_insensitively(self):
        self.assertEqual([p["sku"] for p in catalog.search(PRODUCTS, "kubek")], ["KUB-01", "KUB-03"])

    def test_matches_polish_letters_in_any_case(self):
        self.assertEqual([p["sku"] for p in catalog.search(PRODUCTS, " żółty ")], ["KUB-03"])
        self.assertEqual([p["sku"] for p in catalog.search(PRODUCTS, "ŻELOWY")], ["DLU-04"])

    def test_empty_query_matches_everything(self):
        self.assertEqual(catalog.search(PRODUCTS, ""), PRODUCTS)

    def test_no_match(self):
        self.assertEqual(catalog.search(PRODUCTS, "lampa"), [])

    def test_query_must_be_a_string(self):
        with self.assertRaises(TypeError):
            catalog.search(PRODUCTS, 7)
        with self.assertRaises(TypeError):
            catalog.search(PRODUCTS, None)


if __name__ == "__main__":
    unittest.main()

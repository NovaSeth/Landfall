"""Functional: paginate() raises TypeError for any argument that is not an int (bool included, as the README says) and
ValueError for a negative total_items. Protects against silently accepting floats, strings, None or True/False as
numbers, and against inventing pages for a negative item count."""
import unittest

import _project

pagination = _project.import_project()

NOT_INTS = [True, False, 1.0, 2.5, "3", None, [1], 1j]


class ArgumentErrorsTest(unittest.TestCase):
    def test_non_int_arguments_raise_type_error(self):
        for bad in NOT_INTS:
            for args in ((bad, 1, 10), (25, bad, 10), (25, 1, bad)):
                with self.subTest(args=args):
                    with self.assertRaises(TypeError):
                        pagination.paginate(*args)

    def test_negative_total_raises_value_error(self):
        for total in (-1, -2, -100, -(10**12)):
            with self.subTest(total=total):
                with self.assertRaises(ValueError):
                    pagination.paginate(total, 1, 10)

    def test_valid_extremes_do_not_raise(self):
        pagination.paginate(0, 0, 0)
        pagination.paginate(0, -5, -5)
        pagination.paginate(10**18, 10**18, 10**18)


if __name__ == "__main__":
    unittest.main()

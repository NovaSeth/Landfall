import io
import unittest

from export import read_rows


class ReadRowsTest(unittest.TestCase):
    def test_reads_name_and_nip_in_file_order(self):
        text = "name,nip\nZakład Stolarski Wiśniewski,525-000-12-33\nPiekarnia Łódzka Sp. z o.o.,PL 1234563218\n"
        self.assertEqual(read_rows(io.StringIO(text, newline="")), [
            {"name": "Zakład Stolarski Wiśniewski", "nip": "525-000-12-33"},
            {"name": "Piekarnia Łódzka Sp. z o.o.", "nip": "PL 1234563218"},
        ])

    def test_strips_whitespace_skips_blank_lines_and_ignores_other_columns(self):
        text = 'city,nip,name\nKraków,  7772901126 ,"  Kowalski i Syn  "\n\nGdańsk,,Nowak\n'
        self.assertEqual(read_rows(io.StringIO(text, newline="")), [
            {"name": "Kowalski i Syn", "nip": "7772901126"},
            {"name": "Nowak", "nip": ""},
        ])

    def test_quoted_values_may_contain_commas(self):
        text = 'name,nip\n"Hurtownia ""Pod Lipą"", oddział 2",5250001233\n'
        self.assertEqual(read_rows(io.StringIO(text, newline="")), [
            {"name": 'Hurtownia "Pod Lipą", oddział 2', "nip": "5250001233"},
        ])

    def test_a_short_line_gives_empty_values(self):
        self.assertEqual(read_rows(io.StringIO("name,nip\nSolo\n", newline="")), [{"name": "Solo", "nip": ""}])


if __name__ == "__main__":
    unittest.main()

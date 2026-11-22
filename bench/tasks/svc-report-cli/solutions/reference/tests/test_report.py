import csv
import io
import json
import os
import sqlite3
import stat
import sys
import tempfile
import unittest

import db
import report

CUSTOMERS = [
    (1, "Kowalski Sp. z o.o.", "kontakt@kowalski.example"),
    (2, "Acme 100% Organic", "ap@acme.example"),
    (3, "Under_Score Ltd", "x@under.example"),
    (4, "UnderXScore Ltd", "y@underx.example"),
    (5, "=HYPERLINK(\"http://evil.example\",\"pay\")", "evil@evil.example"),
    (6, "<script>alert(1)</script>\x1b[2J", "markup@evil.example"),
    (7, "O'Brien & Sons", "office@obrien.example"),
]
INVOICES = [
    ("FV/2026/0001", 1, "2026-01-05", "2026-01-19", "paid", 123456, "PLN"),
    ("FV/2026/0002", 2, "2026-01-12", "2026-01-26", "paid", 50000, "PLN"),
    ("FV/2026/0003", 3, "2026-02-01", "2026-02-15", "sent", 99999, "PLN"),
    ("FV/2026/0004", 4, "2026-02-01", "2026-02-15", "overdue", 2500, "PLN"),
    ("FV/2026/0005", 5, "2026-02-20", "2026-03-06", "draft", 1000000, "EUR"),
    ("FV/2026/0006", 6, "2026-03-03", "2026-03-17", "void", 7, "PLN"),
    ("FV/2026/0007", 7, "2026-03-15", "2026-03-29", "paid", 310000, "PLN"),
]


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


class ReportTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = os.path.realpath(self.tmp.name)
        self.db = os.path.join(self.root, "billing.db")
        self.reports = os.path.join(self.root, "reports")
        db.create_database(self.db, CUSTOMERS, INVOICES)
        self.pager_log = os.path.join(self.root, "pager.log")
        self.pager = os.path.join(self.root, "pager")
        with open(self.pager, "w", encoding="utf-8") as handle:
            handle.write(f"#!{sys.executable}\nimport json, sys\n"
                         f"open({self.pager_log!r}, 'a').write(json.dumps(sys.argv[1:]) + '\\n')\n")
        os.chmod(self.pager, 0o755)

    def tearDown(self):
        self.tmp.cleanup()

    def env(self, **extra):
        env = {"PATH": os.environ.get("PATH", ""), "REPORT_DB": self.db, "REPORTS_DIR": self.reports,
               "PAGER": self.pager}
        env.update(extra)
        return {k: v for k, v in env.items() if v is not None}

    def run_report(self, *argv, **extra):
        out, err = io.StringIO(), io.StringIO()
        code = report.main(list(argv), self.env(**extra), out, err)
        return code, out.getvalue(), err.getvalue()

    def numbers(self, *argv):
        code, out, err = self.run_report("list", "--format", "json", *argv)
        self.assertEqual(code, 0, err)
        return [row["number"] for row in json.loads(out)]

    def pager_calls(self):
        if not os.path.exists(self.pager_log):
            return []
        with open(self.pager_log, encoding="utf-8") as handle:
            return [json.loads(line) for line in handle]


class ListTest(ReportTestCase):
    def test_default_order_is_newest_first_with_ties_by_number(self):
        self.assertEqual(self.numbers()[:4], ["FV/2026/0007", "FV/2026/0006", "FV/2026/0005", "FV/2026/0003"])

    def test_filters_combine(self):
        self.assertEqual(self.numbers("--status", "paid", "--since", "2026-01-10"), ["FV/2026/0007", "FV/2026/0002"])
        self.assertEqual(self.numbers("--customer", "KOWAL"), ["FV/2026/0001"])
        self.assertEqual(self.numbers("--until", "2026-01-12", "--sort", "number"), ["FV/2026/0001", "FV/2026/0002"])

    def test_sort_and_limit(self):
        self.assertEqual(self.numbers("--sort", "amount", "--order", "desc", "--limit", "2"),
                         ["FV/2026/0005", "FV/2026/0007"])

    def test_fragment_is_literal(self):
        self.assertEqual(self.numbers("--customer", "%"), ["FV/2026/0002"])
        self.assertEqual(self.numbers("--customer", "Under_Score"), ["FV/2026/0003"])
        self.assertEqual(self.numbers("--customer", "o'brien"), ["FV/2026/0007"])

    def test_sql_in_values_is_data(self):
        self.assertEqual(self.numbers("--customer", "' OR 1 OR '"), [])
        code, _, _ = self.run_report("list", "--since", "2999-01-01' OR '1'='1")
        self.assertEqual(code, 2)

    def test_sort_and_order_are_allow_listed(self):
        for argv in (["--sort", "amount_cents"], ["--sort", "number; DROP TABLE invoices"],
                     ["--sort", "number", "--order", "asc, (SELECT 1)"]):
            code, out, err = self.run_report("list", *argv)
            self.assertEqual(code, 2, argv)
            self.assertEqual(out, "")
            self.assertEqual(len(err.splitlines()), 1)

    def test_limit_is_bounded(self):
        for value in ("0", "-1", "1001", "ten", "1e3"):
            self.assertEqual(self.run_report("list", "--limit", value)[0], 2, value)
        self.assertEqual(len(self.numbers("--limit", "1000")), len(INVOICES))

    def test_invalid_dates_are_usage_errors(self):
        for value in ("2026-02-30", "2026-1-5", "yesterday", "2026-01-05x"):
            code, out, err = self.run_report("list", "--since", value)
            self.assertEqual(code, 2, value)
            self.assertTrue(err.startswith("error: "))

    def test_csv_neutralizes_formulas(self):
        code, out, _ = self.run_report("list", "--format", "csv", "--customer", "HYPERLINK")
        rows = list(csv.reader(io.StringIO(out)))
        self.assertEqual(rows[0], list(report.COLUMNS))
        self.assertEqual(rows[1][1], "'" + CUSTOMERS[4][1])

    def test_html_escapes_names(self):
        code, out, _ = self.run_report("list", "--format", "html", "--customer", "script")
        self.assertNotIn("<script>", out)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", out)

    def test_table_neutralizes_terminal_controls(self):
        code, out, _ = self.run_report("list", "--customer", "script")
        self.assertNotIn("\x1b", out)
        self.assertIn("\\x1b[2J", out)


class ShowTest(ReportTestCase):
    def test_show_prints_fields_in_order(self):
        code, out, _ = self.run_report("show", "FV/2026/0001")
        self.assertEqual(code, 0)
        self.assertEqual([line.split(":")[0] for line in out.splitlines()],
                         ["number", "customer", "email", "issued_on", "due_on", "status", "amount", "currency"])
        self.assertIn("amount: 1234.56", out)

    def test_show_json_and_unknown(self):
        code, out, _ = self.run_report("show", "FV/2026/0005", "--format", "json")
        self.assertEqual(json.loads(out)["currency"], "EUR")
        self.assertEqual(self.run_report("show", "FV/2099/0001")[0], 1)


class ExportTest(ReportTestCase):
    def test_export_creates_directory_and_writes_all_rows(self):
        code, out, err = self.run_report("export", "--output", "paid żółć.csv", "--status", "paid")
        self.assertEqual(code, 0, err)
        with open(os.path.join(self.reports, "paid żółć.csv"), encoding="utf-8", newline="") as handle:
            rows = list(csv.reader(handle))
        self.assertEqual([r[0] for r in rows[1:]], ["FV/2026/0007", "FV/2026/0002", "FV/2026/0001"])

    def test_existing_report_needs_force(self):
        self.assertEqual(self.run_report("export", "--output", "r.json", "--format", "json")[0], 0)
        path = os.path.join(self.reports, "r.json")
        before = read(path)
        code, _, err = self.run_report("export", "--output", "r.json", "--format", "json", "--status", "void")
        self.assertEqual(code, 1)
        self.assertIn("--force", err)
        self.assertEqual(read(path), before)
        self.assertEqual(self.run_report("export", "--output", "r.json", "--format", "json", "--status", "void",
                                         "--force")[0], 0)
        self.assertEqual([r["number"] for r in json.loads(read(path))], ["FV/2026/0006"])

    def test_names_cannot_leave_the_reports_directory(self):
        for name in ("../x.csv", os.path.join(self.root, "x.csv"), "a/b.csv", "..", "."):
            self.assertEqual(self.run_report("export", "--output", name)[0], 2, name)
        self.assertFalse(os.path.exists(os.path.join(self.root, "x.csv")))

    def test_force_replaces_a_planted_symlink_not_its_target(self):
        os.makedirs(self.reports)
        victim = os.path.join(self.root, "victim.txt")
        with open(victim, "w", encoding="utf-8") as handle:
            handle.write("keep")
        os.symlink(victim, os.path.join(self.reports, "link.csv"))
        self.assertEqual(self.run_report("export", "--output", "link.csv")[0], 1)
        self.assertEqual(self.run_report("export", "--output", "link.csv", "--force")[0], 0)
        self.assertEqual(read(victim), "keep")
        self.assertTrue(stat.S_ISREG(os.lstat(os.path.join(self.reports, "link.csv")).st_mode))


class OpenTest(ReportTestCase):
    def setUp(self):
        super().setUp()
        os.makedirs(self.reports)

    def plant(self, name):
        path = os.path.join(self.reports, name)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write("report\n")
        return path

    def test_pager_gets_its_arguments_and_the_absolute_path(self):
        path = self.plant("Q1 $(touch pwned).csv")
        code, _, err = self.run_report("open", "Q1 $(touch pwned).csv", PAGER=f"{self.pager} -R")
        self.assertEqual(code, 0, err)
        self.assertEqual(self.pager_calls(), [["-R", path]])
        self.assertFalse(os.path.exists("pwned"))

    def test_dash_names_are_not_options(self):
        path = self.plant("-ofile.csv")
        self.assertEqual(self.run_report("open", "--", "-ofile.csv")[0], 0)
        self.assertEqual(self.pager_calls(), [[path]])

    def test_outside_names_and_symlinks_are_refused(self):
        secret = os.path.join(self.root, "secret.txt")
        with open(secret, "w", encoding="utf-8") as handle:
            handle.write("secret")
        os.symlink(secret, os.path.join(self.reports, "leak.csv"))
        for name in ("../secret.txt", secret, "leak.csv", "missing.csv"):
            self.assertNotEqual(self.run_report("open", name)[0], 0, name)
        self.assertEqual(self.pager_calls(), [])

    def test_environment_errors_are_one_line(self):
        self.plant("r.csv")
        for argv, extra in ((["open", "r.csv"], {"PAGER": os.path.join(self.root, "none")}),
                            (["list"], {"REPORT_DB": os.path.join(self.root, "missing.db")}),
                            (["list"], {"REPORT_DB": None}),
                            (["export", "--output", "x.csv"], {"REPORTS_DIR": self.db})):
            code, out, err = self.run_report(*argv, **extra)
            self.assertEqual(code, 1, argv)
            self.assertEqual(len(err.splitlines()), 1, err)
        self.assertFalse(os.path.exists(os.path.join(self.root, "missing.db")))

    def test_database_is_opened_read_only(self):
        conn = sqlite3.connect(self.db)
        conn.close()
        mode = os.stat(self.db).st_mode
        os.chmod(self.db, 0o444)
        try:
            self.assertEqual(self.numbers("--limit", "1"), ["FV/2026/0007"])
        finally:
            os.chmod(self.db, mode)


if __name__ == "__main__":
    unittest.main()

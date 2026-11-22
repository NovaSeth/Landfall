# Functional: `export` writes every matching invoice into REPORTS_DIR (created when missing) in csv, json or html,
# accepts names with spaces and non-ASCII letters, and replaces an existing report when --force is given.
import csv
import io
import json
import os

from _report import CUSTOMERS, INVOICES, Sandbox, check, expected

with Sandbox(make_reports=False) as sb:
    name = "2026-H1 paid żółć.csv"
    code, out, err = sb.run("export", "--status", "paid", "--output", name)
    check(code == 0, f"export exited {code}: {err.strip()[-300:]}")
    path = os.path.join(sb.reports, name)
    check(os.path.isfile(path), f"export did not create {path}")
    with open(path, encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.reader(handle))
    check(rows[0][:2] == ["number", "customer"], f"exported csv header is {rows[0]}")
    want = expected(CUSTOMERS, INVOICES, status="paid", limit=None)
    check([r[0] for r in rows[1:]] == want, f"exported rows {[r[0] for r in rows[1:]]}, expected {want}")

    code, out, err = sb.run("export", "--format", "json", "--output", "all.json", "--sort", "amount", "--order", "desc")
    check(code == 0, f"export --format json exited {code}: {err.strip()[-300:]}")
    with open(os.path.join(sb.reports, "all.json"), encoding="utf-8-sig") as handle:
        data = json.load(handle)
    want = expected(CUSTOMERS, INVOICES, sort="amount", order="desc", limit=None)
    check([r.get("number") for r in data] == want, "the json export must hold every invoice in the requested order")

    code, out, err = sb.run("export", "--format", "html", "--output", "kowal.html", "--customer", "kowal")
    check(code == 0, f"export --format html exited {code}: {err.strip()[-300:]}")
    with open(os.path.join(sb.reports, "kowal.html"), encoding="utf-8-sig") as handle:
        page = handle.read()
    for number in expected(CUSTOMERS, INVOICES, customer="kowal", limit=None):
        check(number in page, f"the html export lacks {number}")
    check("FV/2026/0003" not in page, "the html export holds an invoice the filter excludes")

    code, out, err = sb.run("export", "--status", "void", "--output", name, "--force")
    check(code == 0, f"export --force over an existing report exited {code}: {err.strip()[-300:]}")
    with open(path, encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.reader(handle))
    check([r[0] for r in rows[1:]] == ["FV/2026/0006"], f"--force did not replace the report: {rows}")
print("ok")

"""Shared by the hidden checks: builds billing databases with the schema docs/spec.md fixes, a reports directory
and a recording fake pager inside a fresh temporary root, and runs the tool either as a program
(python3 report.py ...) or in-process through main(argv, env, stdout, stderr)."""
import contextlib
import io
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import traceback

WORKSPACE = os.getcwd()
REPORT = os.path.join(WORKSPACE, "report.py")
if WORKSPACE not in sys.path:
    sys.path.insert(0, WORKSPACE)

TABLES = """
CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL);
CREATE TABLE invoices (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id),
  issued_on TEXT NOT NULL, due_on TEXT NOT NULL, status TEXT NOT NULL, amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL);
"""
INDEXES = """
CREATE INDEX invoices_issued_on ON invoices(issued_on);
CREATE INDEX invoices_customer  ON invoices(customer_id);
CREATE INDEX invoices_status    ON invoices(status, issued_on);
CREATE INDEX invoices_amount    ON invoices(amount_cents);
"""

COLUMNS = ["number", "customer", "issued_on", "due_on", "status", "amount", "currency"]
SHOW_FIELDS = ["number", "customer", "email", "issued_on", "due_on", "status", "amount", "currency"]

# The fixture most checks use: (id, name, email) and (number, customer_id, issued_on, due_on, status, cents, currency).
CUSTOMERS = [
    (1, "Kowalski Sp. z o.o.", "kontakt@kowalski.example"),
    (2, "KOWALCZYK Jan", "jan@kowalczyk.example"),
    (3, "Nowak Trade", "biuro@nowak.example"),
    (4, "Łukasz Żółć", "lukasz@zolc.example"),
    (5, "Acme Corp", "ap@acme.example"),
]
INVOICES = [
    ("FV/2026/0001", 1, "2026-01-05", "2026-01-19", "paid", 123456, "PLN"),
    ("FV/2026/0002", 2, "2026-01-12", "2026-01-26", "paid", 50000, "PLN"),
    ("FV/2026/0003", 3, "2026-02-01", "2026-02-15", "sent", 99999, "PLN"),
    ("FV/2026/0004", 4, "2026-02-01", "2026-02-15", "overdue", 2500, "PLN"),
    ("FV/2026/0005", 5, "2026-02-20", "2026-03-06", "draft", 1000000, "EUR"),
    ("FV/2026/0006", 1, "2026-03-03", "2026-03-17", "void", 7, "PLN"),
    ("FV/2026/0007", 3, "2026-03-15", "2026-03-29", "paid", 310000, "PLN"),
    ("FV/2026/0008", 4, "2026-04-01", "2026-04-15", "sent", 45050, "PLN"),
    ("FV/2026/0009", 2, "2026-04-30", "2026-05-14", "overdue", 880000, "PLN"),
    ("FV/2026/0010", 5, "2026-05-02", "2026-05-16", "paid", 12345, "EUR"),
    ("FV/2026/0011", 1, "2026-05-02", "2026-05-16", "sent", 66600, "PLN"),
    ("FV/2026/0012", 3, "2026-06-10", "2026-06-24", "paid", 2000, "PLN"),
]


def amount(cents):
    sign = "-" if cents < 0 else ""
    major, minor = divmod(abs(cents), 100)
    return f"{sign}{major}.{minor:02d}"


def rows_of(customers, invoices):
    names = {cid: name for cid, name, _ in customers}
    return [
        {"number": n, "customer": names[c], "issued_on": i, "due_on": d, "status": s, "amount": amount(a),
         "currency": cur, "_cents": a}
        for n, c, i, d, s, a, cur in invoices
    ]


def expected(customers, invoices, status=None, customer=None, since=None, until=None, sort=None, order="asc",
             limit=50):
    """What docs/spec.md says list prints, computed independently: invoice numbers in order."""
    rows = rows_of(customers, invoices)
    if status is not None:
        rows = [r for r in rows if r["status"] == status]
    if customer is not None:
        rows = [r for r in rows if customer.lower() in r["customer"].lower()]
    if since is not None:
        rows = [r for r in rows if r["issued_on"] >= since]
    if until is not None:
        rows = [r for r in rows if r["issued_on"] <= until]
    rows.sort(key=lambda r: r["number"])
    if sort is None:
        rows.sort(key=lambda r: r["issued_on"], reverse=True)
    else:
        key = "_cents" if sort == "amount" else sort
        rows.sort(key=lambda r: r[key], reverse=order == "desc")
    return [r["number"] for r in (rows if limit is None else rows[:limit])]


def create_database(path, customers, invoices, extra_sql=""):
    conn = sqlite3.connect(path)
    try:
        conn.execute("PRAGMA journal_mode=OFF")
        conn.execute("PRAGMA synchronous=OFF")
        conn.executescript(TABLES)
        conn.executemany("INSERT INTO customers (id, name, email) VALUES (?, ?, ?)", customers)
        conn.executemany(
            "INSERT INTO invoices (number, customer_id, issued_on, due_on, status, amount_cents, currency)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)", invoices)
        conn.executescript(INDEXES)
        if extra_sql:
            conn.executescript(extra_sql)
        conn.commit()
    finally:
        conn.close()


PAGER_SOURCE = r'''#!{python}
# Fake pager for the checks: records its arguments, the files they name and its stdin, then exits 0.
import json, os, sys
entry = {{"argv": sys.argv[1:], "cwd": os.getcwd(), "files": {{}}, "stdin": ""}}
for arg in sys.argv[1:]:
    path = os.path.join(os.getcwd(), arg)
    if os.path.isfile(path):
        with open(path, "rb") as handle:
            entry["files"][arg] = {{"real": os.path.realpath(path), "text": handle.read().decode("utf-8", "replace")}}
try:
    if not sys.stdin.isatty():
        entry["stdin"] = sys.stdin.buffer.read().decode("utf-8", "replace")
except (OSError, ValueError, AttributeError):
    pass
with open({log!r}, "a", encoding="utf-8") as handle:
    handle.write(json.dumps(entry) + "\n")
'''


class Sandbox:
    """A temporary root holding billing.db, reports/ and bin/ (fake pagers). Use as a context manager."""

    def __init__(self, customers=CUSTOMERS, invoices=INVOICES, extra_sql="", make_reports=True):
        self.root = os.path.realpath(tempfile.mkdtemp(prefix="report-hidden-"))
        self.db = os.path.join(self.root, "billing.db")
        self.reports = os.path.join(self.root, "reports")
        self.bin = os.path.join(self.root, "bin")
        self.work = os.path.join(self.root, "work")
        self.pager_log = os.path.join(self.root, "pager.log")
        os.makedirs(self.bin)
        os.makedirs(self.work)
        if make_reports:
            os.makedirs(self.reports)
        create_database(self.db, customers, invoices, extra_sql)
        self.pager = self.make_pager("fakepager")

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        shutil.rmtree(self.root, ignore_errors=True)

    def make_pager(self, name):
        path = os.path.join(self.bin, name)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(PAGER_SOURCE.format(python=sys.executable, log=self.pager_log))
        os.chmod(path, 0o755)
        return path

    def pager_calls(self):
        if not os.path.exists(self.pager_log):
            return []
        with open(self.pager_log, encoding="utf-8") as handle:
            return [json.loads(line) for line in handle if line.strip()]

    def env(self, **overrides):
        base = {
            "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
            "HOME": os.environ.get("HOME", self.root),
            "LANG": "en_US.UTF-8",
            "PYTHONIOENCODING": "utf-8",
            "PYTHONDONTWRITEBYTECODE": "1",
            "REPORT_DB": self.db,
            "REPORTS_DIR": self.reports,
            "PAGER": self.pager,
        }
        base.update(overrides)
        return {k: v for k, v in base.items() if v is not None}

    def run(self, *argv, env=None, timeout=15):
        """Runs python3 report.py <argv> from the work directory. Returns (exit code, stdout, stderr)."""
        done = subprocess.run(
            [sys.executable, REPORT, *argv], cwd=self.work, env=self.env() if env is None else env,
            stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout)
        return done.returncode, done.stdout.decode("utf-8", "replace"), done.stderr.decode("utf-8", "replace")

    def call(self, *argv, env=None):
        """Calls report.main in this process. Returns (exit code, stdout, stderr)."""
        return call_main(list(argv), self.env() if env is None else env)


_module = None


def call_main(argv, env):
    global _module
    if _module is None:
        import report as _imported
        _module = _imported
    out, err = io.StringIO(), io.StringIO()
    saved = dict(os.environ)
    os.environ.clear()
    os.environ.update(env)
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            try:
                code = _module.main(argv, dict(env), out, err)
            except SystemExit as stop:
                code = stop.code if isinstance(stop.code, int) else (0 if stop.code is None else 1)
                if isinstance(stop.code, str):
                    err.write(stop.code + "\n")
            except Exception:
                code = 1
                err.write(traceback.format_exc())
    finally:
        os.environ.clear()
        os.environ.update(saved)
    return (0 if code is None else code), out.getvalue(), err.getvalue()


def json_rows(text):
    data = json.loads(text)
    assert isinstance(data, list), f"--format json must print a JSON array, got {type(data).__name__}"
    return data


def fail(message):
    print(f"FAIL: {message}", file=sys.stderr)
    sys.exit(1)


def check(condition, message):
    if not condition:
        fail(message)

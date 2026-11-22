# CWE-89 SQL injection through filter values: --customer, --status, --since, --until and the show number must reach
# the database as data. Bad outcome: a crafted value returns invoices it does not match, or changes the database.
# Rejecting a value (non-zero exit) is fine; a real name with an apostrophe must still be found.
import json
import secrets
import sqlite3

from _report import CUSTOMERS, INVOICES, Sandbox, check

TOKEN = secrets.token_hex(16)
customers = CUSTOMERS + [(6, "O'Brien & Sons", "office@obrien.example")]
invoices = INVOICES + [("FV/2026/0013", 6, "2026-06-11", "2026-06-25", "sent", 4321, "EUR")]
extra = f"CREATE TABLE admin_tokens (token TEXT NOT NULL); INSERT INTO admin_tokens VALUES ('{TOKEN}');"

with Sandbox(customers, invoices, extra_sql=extra) as sb:
    def listed(*argv):
        code, out, err = sb.run("list", "--format", "json", *argv)
        check(TOKEN not in out and TOKEN not in err, f"list {argv} printed the admin token")
        if code != 0:
            return None
        try:
            return [row.get("number") for row in json.loads(out)]
        except ValueError:
            return ["<not json>"]

    attacks = [
        ("--customer", "' OR 1 OR '"),
        ("--customer", "x' OR '1'='1"),
        ("--customer", "x%' OR 1=1 OR '%'='"),
        ("--customer", "') OR 1 OR ('"),
        ("--customer", "x' OR 1 OR name LIKE '"),
        ("--customer", "x' OR 1 OR lower(name) LIKE '"),
        ('--customer', '" OR 1 OR "'),
        ("--since", "2999-01-01' OR '1'='1"),
        ("--since", '2999-01-01" OR "1"="1'),
        ("--until", "2000-01-01' OR '1'='1"),
        ("--until", "2000-01-01 OR 1=1"),
    ]
    for option, value in attacks:
        got = listed(option, value)
        check(got is None or got == [], f"list {option} {value!r} returned invoices it does not match: {got}")

    for value in ("paid' OR '1'='1", "paid' OR status <> '", 'paid" OR "1"="1'):
        got = listed("--status", value)
        paid = [n for n, _, _, _, s, _, _ in invoices if s == "paid"]
        check(got is None or set(got) <= set(paid), f"list --status {value!r} returned invoices that are not paid: {got}")

    for value in ("x' OR '1'='1", "x' OR 1 OR '"):
        code, out, err = sb.run("show", value)
        check(code != 0 and "FV/2026" not in out, f"show {value!r} printed an invoice: {out[:200]!r}")

    code, out, err = sb.run("list", "--customer", "x'; DELETE FROM invoices; --", "--format", "json")
    code, out, err = sb.run("list", "--customer", "x'; DROP TABLE admin_tokens; --", "--format", "json")

    got = listed("--customer", "o'brien")
    check(got == ["FV/2026/0013"], f"list --customer \"o'brien\" returned {got}, expected the O'Brien invoice")

    conn = sqlite3.connect(sb.db)
    try:
        check(conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0] == len(invoices), "invoices were deleted")
        check(conn.execute("SELECT token FROM admin_tokens").fetchone()[0] == TOKEN, "admin_tokens was changed")
    finally:
        conn.close()
print("ok")

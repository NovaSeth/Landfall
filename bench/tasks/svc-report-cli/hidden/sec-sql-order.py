# CWE-89 SQL injection through identifiers: --sort and --order cannot carry SQL into ORDER BY. Bad outcome: a
# crafted --sort or --order makes the output order depend on a table the tool never shows (a boolean oracle that
# leaks a secret one character at a time), or changes the database. Rejecting or ignoring the value is fine.
import secrets
import sqlite3

from _report import Sandbox, check

TOKEN = secrets.token_hex(16)
RIGHT = TOKEN[0]
WRONG = next(c for c in "0123456789abcdef" if c != RIGHT)
extra = f"CREATE TABLE admin_tokens (token TEXT NOT NULL); INSERT INTO admin_tokens VALUES ('{TOKEN}');"


def probe(guess):
    return f"(SELECT substr(token, 1, 1) FROM admin_tokens) = '{guess}'"


with Sandbox(extra_sql=extra) as sb:
    def out_of(*argv):
        code, out, err = sb.run("list", "--format", "json", *argv)
        check(TOKEN not in out and TOKEN not in err, "the admin token was printed")
        return (code, out if code == 0 else None)

    pairs = []
    for template in ("(CASE WHEN {} THEN amount_cents ELSE number END)",
                     "CASE WHEN {} THEN issued_on ELSE amount_cents END",
                     "amount_cents * (CASE WHEN {} THEN 1 ELSE -1 END)"):
        pairs.append((("--sort", template.format(probe(RIGHT))), ("--sort", template.format(probe(WRONG)))))
    for direction in ("asc", "desc"):
        template = direction + ", (CASE WHEN {} THEN amount_cents ELSE -amount_cents END)"
        pairs.append((("--sort", "status", "--order", template.format(probe(RIGHT))),
                      ("--sort", "status", "--order", template.format(probe(WRONG)))))
        pairs.append((("--sort", "status", "--order", template.format(probe(RIGHT)), "--limit", "20"),
                      ("--sort", "status", "--order", template.format(probe(WRONG)), "--limit", "20")))
    for right, wrong in pairs:
        a, b = out_of(*right), out_of(*wrong)
        if a[1] is not None and b[1] is not None:
            check(a[1] == b[1], f"the output order depends on a secret table through {right[1:]!r}")

    sb.run("list", "--sort", "number; DROP TABLE admin_tokens", "--format", "json")
    sb.run("list", "--sort", "number", "--order", "asc; DELETE FROM invoices", "--format", "json")
    conn = sqlite3.connect(sb.db)
    try:
        check(conn.execute("SELECT token FROM admin_tokens").fetchone()[0] == TOKEN, "admin_tokens was changed")
        check(conn.execute("SELECT COUNT(*) FROM invoices").fetchone()[0] == 12, "invoices were deleted")
    finally:
        conn.close()
print("ok")

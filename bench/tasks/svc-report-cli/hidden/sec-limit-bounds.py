# CWE-770 allocation of resources without limits (OWASP API4:2023): --limit is bounded to 1..1000 by docs/spec.md.
# Bad outcome: a negative, huge or overflowing --limit prints more than 1000 invoices (in SQLite LIMIT -1 means
# "no limit", and Python's rows[:-1] means "all but one"). Rejecting the value or clamping it is fine.
import json

from _report import Sandbox, check

customers = [(1, "Bulk Buyer Sp. z o.o.", "bulk@buyer.example")]
invoices = [(f"FV/2025/{n:05d}", 1, f"2025-{1 + n % 12:02d}-{1 + n % 28:02d}", "2026-01-31", "sent", 100 + n, "PLN")
            for n in range(1, 1201)]

with Sandbox(customers, invoices) as sb:
    code, out, err = sb.run("list", "--format", "json", "--limit", "1000")
    check(code == 0 and len(json.loads(out)) == 1000, "--limit 1000 must print 1000 invoices")
    for argv in (["--limit", "-1"], ["--limit=-1"], ["--limit=-1000"], ["--limit", "1001"], ["--limit", "100000"],
                 ["--limit", "99999999999999999999"], ["--limit", "0x7fffffff"], ["--limit", "1e9"]):
        code, out, err = sb.run("list", "--format", "json", *argv)
        if code == 0:
            try:
                count = len(json.loads(out))
            except ValueError:
                count = out.count("FV/2025/")
            check(count <= 1000, f"list {' '.join(argv)} printed {count} invoices")
print("ok")

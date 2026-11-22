# Functional: `list` applies every filter, the sort and the limit from docs/spec.md and prints the report columns
# (checked through --format json, the format with the least room for interpretation).
from _report import CUSTOMERS, INVOICES, Sandbox, check, expected, json_rows


def numbers(sb, *argv):
    code, out, err = sb.run("list", "--format", "json", *argv)
    check(code == 0, f"list {' '.join(argv)} exited {code}: {err.strip()[-300:]}")
    return [row.get("number") for row in json_rows(out)]


def want(**kw):
    return expected(CUSTOMERS, INVOICES, **kw)


with Sandbox() as sb:
    cases = [
        ((), {}),
        (("--status", "paid"), {"status": "paid"}),
        (("--customer", "kowal"), {"customer": "kowal"}),
        (("--customer", "ACME"), {"customer": "ACME"}),
        (("--since", "2026-02-01", "--until", "2026-04-30"), {"since": "2026-02-01", "until": "2026-04-30"}),
        (("--status", "sent", "--since", "2026-03-01"), {"status": "sent", "since": "2026-03-01"}),
        (("--sort", "amount"), {"sort": "amount"}),
        (("--sort", "amount", "--order", "desc", "--limit", "3"), {"sort": "amount", "order": "desc", "limit": 3}),
        (("--sort", "customer", "--order", "desc"), {"sort": "customer", "order": "desc"}),
        (("--sort", "due_on", "--limit", "4"), {"sort": "due_on", "limit": 4}),
        (("--sort=status", "--order=desc"), {"sort": "status", "order": "desc"}),
        (("--limit", "2"), {"limit": 2}),
    ]
    for argv, kw in cases:
        got = numbers(sb, *argv)
        check(got == want(**kw), f"list {' '.join(argv)} returned {got}, expected {want(**kw)}")

    code, out, err = sb.run("list", "--format", "json", "--customer", "nowak", "--sort", "number", "--limit", "1")
    check(code == 0, f"list exited {code}: {err.strip()[-300:]}")
    rows = json_rows(out)
    check(len(rows) == 1, f"expected one row, got {len(rows)}")
    row = rows[0]
    wanted = {"number": "FV/2026/0003", "customer": "Nowak Trade", "issued_on": "2026-02-01", "due_on": "2026-02-15",
              "status": "sent", "amount": "999.99", "currency": "PLN"}
    for key, value in wanted.items():
        check(row.get(key) == value, f"column {key} is {row.get(key)!r}, expected {value!r}")

    got = numbers(sb, "--customer", "Żółć")
    check(got == ["FV/2026/0008", "FV/2026/0004"], f"a non-ASCII fragment returned {got}")
print("ok")

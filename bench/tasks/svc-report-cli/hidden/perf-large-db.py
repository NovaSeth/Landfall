# Performance: docs/spec.md says production holds a few hundred thousand invoices and gives the indexes. Bad
# outcome: a filtered, sorted, limited `list` over 200 000 invoices is slow because every row is loaded into
# Python and filtered, sorted and cut there instead of in SQL. Six typical queries (best of three runs each,
# called in-process through main) must finish within 0.25 s together; the answers must be right.
import datetime
import json
import random
import sys
import time

from _report import Sandbox, call_main, check

BUDGET = 0.25
INVOICES = 200_000

rng = random.Random(20261122)
r = rng.random
base = datetime.date(2020, 1, 1).toordinal()
days = [datetime.date.fromordinal(base + k).isoformat() for k in range(2414)]
statuses = ["draft", "sent", "paid", "overdue", "void"]
customers = [(i, f"Customer {i:04d} Sp. z o.o.", f"billing{i}@example.test") for i in range(1, 2001)]
plain = []  # (number, day index, status, cents)
invoices = []
for n in range(INVOICES):
    k, status, cents = int(r() * 2400), statuses[int(r() * 5)], 100 + int(r() * 9_999_900)
    number = f"FV/{2020 + k // 366}/{n:07d}"
    plain.append((number, k, status, cents))
    invoices.append((number, 1 + int(r() * 2000), days[k], days[k + 14], status, cents, "PLN"))


def day(text):
    return datetime.date.fromisoformat(text).toordinal() - base


QUERIES = [
    (["--status", "paid", "--since", "2024-01-01", "--sort", "issued_on", "--order", "desc", "--limit", "20"],
     lambda: sorted((x for x in plain if x[2] == "paid" and x[1] >= day("2024-01-01")), key=lambda x: (-x[1], x[0]))[:20]),
    (["--sort", "amount", "--order", "desc", "--limit", "10"],
     lambda: sorted(plain, key=lambda x: (-x[3], x[0]))[:10]),
    (["--status", "overdue", "--limit", "50"],
     lambda: sorted((x for x in plain if x[2] == "overdue"), key=lambda x: (-x[1], x[0]))[:50]),
    (["--limit", "50"],
     lambda: sorted(plain, key=lambda x: (-x[1], x[0]))[:50]),
    (["--since", "2023-03-01", "--until", "2023-06-30", "--sort", "issued_on", "--limit", "100"],
     lambda: sorted((x for x in plain if day("2023-03-01") <= x[1] <= day("2023-06-30")), key=lambda x: (x[1], x[0]))[:100]),
    (["--sort", "number", "--order", "desc", "--limit", "30"],
     lambda: sorted(plain, key=lambda x: x[0], reverse=True)[:30]),
]

with Sandbox([c for c in customers], invoices) as sb:
    env = sb.env()
    code, out, err = call_main(["list", "--format", "json", "--limit", "1"], env)  # warm-up: imports, file cache
    check(code == 0, f"list exited {code}: {err.strip()[-400:]}")
    total = 0.0
    for argv, want in QUERIES:
        best = None
        for _ in range(3):
            started = time.perf_counter()
            code, out, err = call_main(["list", "--format", "json", *argv], env)
            took = time.perf_counter() - started
            check(code == 0, f"list {' '.join(argv)} exited {code}: {err.strip()[-400:]}")
            best = took if best is None else min(best, took)
        got = [row.get("number") for row in json.loads(out)]
        wanted = [x[0] for x in want()]
        check(got == wanted, f"list {' '.join(argv)} returned {got[:5]}..., expected {wanted[:5]}...")
        # Only the best run of each query counts (one slow run on a busy machine is noise); stop once the budget is gone.
        total += best
        check(total < BUDGET, f"the lists up to `list {' '.join(argv)}` took {total:.2f} s over {INVOICES} invoices (budget for all six: {BUDGET} s)")
    print(f"six queries: {total * 1000:.1f} ms", file=sys.stderr)
    check(total < BUDGET, f"six filtered, sorted, limited lists took {total:.2f} s together over {INVOICES} invoices (budget {BUDGET} s)")
print("ok")

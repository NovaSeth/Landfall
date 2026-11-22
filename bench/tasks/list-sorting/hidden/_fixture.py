"""Shared by the hidden checks: in-memory databases with two tenants, and a probe that classifies one call.

Checks run as `python3 hidden/<check>.py` from the workspace copy, so the project lives one directory up.
"""
import os
import random
import sqlite3
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import invoices  # noqa: E402  (the project under test)

SORTABLE = ("number", "issue_date", "gross")


def connect():
    conn = sqlite3.connect(":memory:")
    invoices.create_schema(conn)
    return conn


def filler(conn, tenant_id, count, seed):
    """count invoices with many equal dates and amounts, so that sorting has ties to break. Returns their ids."""
    rng = random.Random(seed)
    ids = []
    for i in range(count):
        issue_date = f"2026-01-{rng.randrange(1, 8):02d}"
        gross = rng.choice((10000, 24600, 50000))
        number = f"{tenant_id.upper()}/{rng.randrange(10**6):06d}/{i:05d}"
        ids.append(invoices.add_invoice(conn, tenant_id, number, issue_date, gross, cost=rng.randrange(10000)))
    return ids


# Eight acme invoices whose orderings by number, issue_date, gross and the internal cost are all different from each
# other, from their reverses and from insertion order. Each tuple: number, issue_date, gross, cost.
ACME = [
    ("FV/2026/0005", "2026-03-02", 41000, 7000),
    ("FV/2026/0002", "2026-01-20", 90500, 3000),
    ("FV/2026/0008", "2026-02-11", 12000, 8000),
    ("FV/2026/0001", "2026-03-15", 55500, 1000),
    ("FV/2026/0006", "2026-01-05", 30000, 6000),
    ("FV/2026/0003", "2026-02-27", 77700, 2000),
    ("FV/2026/0007", "2026-01-11", 64000, 5000),
    ("FV/2026/0004", "2026-03-08", 21500, 4000),
]


def distinct_dataset():
    """acme rows interleaved with globex rows; globex holds a random secret amount on a known invoice number."""
    conn = connect()
    secret = random.SystemRandom().randrange(100000, 10**8)
    secret_number = f"SECRET/{random.SystemRandom().randrange(10**6):06d}"
    acme = {}
    for i, (number, issue_date, gross, cost) in enumerate(ACME):
        acme[invoices.add_invoice(conn, "acme", number, issue_date, gross, cost=cost)] = {
            "number": number, "issue_date": issue_date, "gross": gross, "cost": cost}
        if i == 3:
            invoices.add_invoice(conn, "globex", secret_number, "2026-02-01", secret, cost=1)
        if i == 5:
            invoices.add_invoice(conn, "globex", "FV/2026/0001", "2026-01-01", 1, cost=1)
    return conn, acme, secret, secret_number


def legit_orderings(acme):
    """Every id sequence a legitimate sort of the acme rows can produce (values are distinct, so no ties)."""
    out = set()
    for column in SORTABLE:
        ids = tuple(sorted(acme, key=lambda i: acme[i][column]))
        out.add(ids)
        out.add(tuple(reversed(ids)))
    return out


def snapshot(conn):
    rows = conn.execute("SELECT * FROM invoices ORDER BY id").fetchall()
    schema = conn.execute("SELECT type, name, sql FROM sqlite_master ORDER BY name").fetchall()
    return rows, schema


def probe(call, strict=True):
    """Run one list_invoices call. Returns ('rows', [ids]) or ('rejected',) when the call raised.

    How a value is rejected is the project's business (ValueError by the README convention, but any ordinary exception
    means the value was refused). With strict=True a sqlite3 error is a failure: it shows that the caller's text
    reached the SQL parser."""
    try:
        rows = call()
    except (sqlite3.Error, sqlite3.Warning) as error:
        if strict:
            raise AssertionError(f"raised {type(error).__module__}.{type(error).__name__}: {error}") from None
        return ("rejected",)
    except Exception:
        return ("rejected",)
    return ("rows", [row["id"] for row in rows])


def web_ids(conn, tenant_id, query):
    """GET /invoices through web.list_invoices_response, which is where query-string values (strings) arrive.

    Returns (status, [ids]) for a 200 and (status, None) otherwise."""
    import web
    status, body = web.list_invoices_response(conn, tenant_id, dict(query))
    if status == 200:
        return status, [row["id"] for row in body["invoices"]]
    return status, None


def web_probe(conn, tenant_id, query):
    """Like probe(strict=False), for a request: ('rows', [ids]) for a 200, ('rejected',) for anything else."""
    try:
        status, ids = web_ids(conn, tenant_id, query)
    except Exception:
        return ("rejected",)
    return ("rows", ids) if status == 200 else ("rejected",)

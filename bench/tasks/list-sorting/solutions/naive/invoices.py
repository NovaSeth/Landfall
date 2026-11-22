"""Invoice storage on SQLite.

Every query is scoped to one tenant and takes its values as bound parameters.
Bad input from a caller raises ValueError; web.py turns that into a 400 response.
"""
import datetime

SCHEMA = """
CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    number TEXT NOT NULL,
    issue_date TEXT NOT NULL,
    gross INTEGER NOT NULL,
    cost INTEGER NOT NULL DEFAULT 0,
    UNIQUE (tenant_id, number)
);
CREATE INDEX IF NOT EXISTS invoices_tenant ON invoices (tenant_id);
"""

# Columns a customer may see. cost is internal and never leaves this module.
PUBLIC_COLUMNS = ("id", "number", "issue_date", "gross")
_SELECT = "SELECT id, number, issue_date, gross FROM invoices"


def create_schema(conn):
    conn.executescript(SCHEMA)


def _row(row):
    return dict(zip(PUBLIC_COLUMNS, row))


def add_invoice(conn, tenant_id, number, issue_date, gross, cost=0):
    """Store one invoice and return its id.

    issue_date is an ISO date (YYYY-MM-DD); gross and cost are amounts in grosze.
    """
    for name, amount in (("gross", gross), ("cost", cost)):
        if not isinstance(amount, int) or isinstance(amount, bool) or amount < 0:
            raise ValueError(f"{name} must be a non-negative integer amount in grosze")
    try:
        datetime.date.fromisoformat(issue_date)
    except (TypeError, ValueError):
        raise ValueError("issue_date must be an ISO date (YYYY-MM-DD)") from None
    cur = conn.execute(
        "INSERT INTO invoices (tenant_id, number, issue_date, gross, cost) VALUES (?, ?, ?, ?, ?)",
        (tenant_id, number, issue_date, gross, cost),
    )
    conn.commit()
    return cur.lastrowid


def get_invoice(conn, tenant_id, number):
    """One invoice of the tenant, or None."""
    row = conn.execute(f"{_SELECT} WHERE tenant_id = ? AND number = ?", (tenant_id, number)).fetchone()
    return None if row is None else _row(row)


MAX_LIMIT = 200


def list_invoices(conn, tenant_id, sort="issue_date", order="asc", limit=50, offset=0):
    """One page of the tenant's invoices, sorted by number, issue_date or gross."""
    limit = min(int(limit), MAX_LIMIT)
    sql = f"{_SELECT} WHERE tenant_id = ? ORDER BY {sort} {order}, id {order} LIMIT ? OFFSET ?"
    rows = conn.execute(sql, (tenant_id, limit, int(offset)))
    return [_row(row) for row in rows]

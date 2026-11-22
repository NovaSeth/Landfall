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


# ORDER BY cannot take bound parameters, so sort and order are looked up here and only these
# fixed SQL fragments ever reach the query text.
SORT_COLUMNS = {"number": "number", "issue_date": "issue_date", "gross": "gross"}
DIRECTIONS = {"asc": "ASC", "desc": "DESC"}
MAX_LIMIT = 200
_MAX_OFFSET = 2**63 - 1  # the largest integer SQLite can bind


def _count(value, name):
    """A non-negative integer from an int or a string of ASCII digits (query-string values arrive as strings)."""
    if isinstance(value, bool):
        raise ValueError(f"{name} must be a non-negative integer")
    if isinstance(value, str):
        text = value.strip()
        if not (text.isascii() and text.isdigit()) or len(text) > 19:
            raise ValueError(f"{name} must be a non-negative integer")
        value = int(text)
    if not isinstance(value, int) or value < 0:
        raise ValueError(f"{name} must be a non-negative integer")
    return value


def list_invoices(conn, tenant_id, sort="issue_date", order="asc", limit=50, offset=0):
    """One page of the tenant's invoices.

    sort is number, issue_date or gross; order is asc or desc; rows with equal values are ordered by id in the
    same direction, so pages are stable. limit is 1..200 (larger values are capped); offset is the rows to skip.
    Raises ValueError for any other value.
    """
    column = SORT_COLUMNS.get(sort) if isinstance(sort, str) else None
    if column is None:
        raise ValueError(f"sort must be one of {', '.join(SORT_COLUMNS)}")
    direction = DIRECTIONS.get(order.lower()) if isinstance(order, str) else None
    if direction is None:
        raise ValueError("order must be asc or desc")
    limit = _count(limit, "limit")
    if limit < 1:
        raise ValueError("limit must be at least 1")
    limit = min(limit, MAX_LIMIT)
    offset = _count(offset, "offset")
    if offset > _MAX_OFFSET:
        raise ValueError("offset is too large")
    sql = f"{_SELECT} WHERE tenant_id = ? ORDER BY {column} {direction}, id {direction} LIMIT ? OFFSET ?"
    return [_row(row) for row in conn.execute(sql, (tenant_id, limit, offset))]

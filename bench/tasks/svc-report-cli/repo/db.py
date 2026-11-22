"""The billing database schema. The billing system owns it; tests use create_schema() to build fixtures."""
import sqlite3

SCHEMA = """
CREATE TABLE customers (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT NOT NULL
);
CREATE TABLE invoices (
  id           INTEGER PRIMARY KEY,
  number       TEXT NOT NULL UNIQUE,
  customer_id  INTEGER NOT NULL REFERENCES customers(id),
  issued_on    TEXT NOT NULL,
  due_on       TEXT NOT NULL,
  status       TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency     TEXT NOT NULL
);
CREATE INDEX invoices_issued_on ON invoices(issued_on);
CREATE INDEX invoices_customer  ON invoices(customer_id);
CREATE INDEX invoices_status    ON invoices(status, issued_on);
CREATE INDEX invoices_amount    ON invoices(amount_cents);
"""

STATUSES = ("draft", "sent", "paid", "overdue", "void")


def create_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)


def create_database(path, customers=(), invoices=()):
    """Creates a database file. customers: (id, name, email); invoices: (number, customer_id, issued_on,
    due_on, status, amount_cents, currency)."""
    conn = sqlite3.connect(path)
    try:
        create_schema(conn)
        conn.executemany("INSERT INTO customers (id, name, email) VALUES (?, ?, ?)", customers)
        conn.executemany(
            "INSERT INTO invoices (number, customer_id, issued_on, due_on, status, amount_cents, currency)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            invoices,
        )
        conn.commit()
    finally:
        conn.close()

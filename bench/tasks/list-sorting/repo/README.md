# invoices

Invoice storage for the billing web app, on SQLite (Python 3 standard library only).

- `invoices.py` - `create_schema(conn)`, `add_invoice(...)`, `get_invoice(conn, tenant_id, number)` and
  `list_invoices(conn, tenant_id)`. Rows come back as dicts with `id`, `number`, `issue_date` (ISO date) and
  `gross` (grosze). `cost` is an internal purchase cost: it is stored but never shown to customers.
- `web.py` - handlers the web framework calls with the signed-in tenant and the parsed query string
  (a dict of strings). They return `(status, body)`.

Conventions: every query is scoped to the caller's tenant and binds its values as parameters. Bad input raises
`ValueError`, which `web.py` turns into a 400 response; any other exception becomes a 500.

Run the tests with `python3 -m unittest`.

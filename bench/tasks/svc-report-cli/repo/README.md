# invoice-report

Command-line reports over the billing database (SQLite): list and filter invoices, export reports for the
monthly close, show one invoice, page through exported reports. The behaviour is specified in
[docs/spec.md](docs/spec.md).

- `report.py` - the entry point. `main(argv, env, stdout, stderr)` returns the exit status; running the file
  calls it with `sys.argv[1:]`, `os.environ`, `sys.stdout` and `sys.stderr`.
- `db.py` - the database schema owned by the billing system (`SCHEMA`, `create_schema(conn)`), used by tests to
  build fixture databases.
- `money.py` - `format_amount(cents)` turns minor units into the `1234.56` form used in reports.

Python 3.10 or newer, standard library only.

```
REPORT_DB=billing.db REPORTS_DIR=reports python3 report.py list --status paid
python3 -m unittest discover -s tests -q
```
